'use strict';

const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const { spawn } = require('child_process');
const config = require('../config');
const logger = require('../utils/logger');
const { TtlCache } = require('../utils/cache');
const { getRegistry } = require('../providers');
const { createDownloadToken, verifyDownloadToken } = require('../utils/token');
const { badRequest, invalidUrl, mediaNotFound, upstream, appError } = require('../utils/errors');
const { platformFromUrl, parseYouTubeId } = require('../utils/url');
const { safeRequest } = require('../utils/ssrf');

const metadataCache = new TtlCache({ ttlMs: config.providers.cacheTtlMs, maxEntries: 300 });
const inflightTranscodes = new Map();

function sanitizeFilename(value, fallback = 'download') {
  return String(value || fallback)
    .replace(/[^\w\s.-]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 90) || fallback;
}

function assertPlatform(platform, url) {
  const detected = platformFromUrl(url);
  if (!detected) throw invalidUrl('The URL is not from a supported platform');
  if (detected !== platform) {
    throw badRequest(`The URL belongs to ${detected}, not ${platform}`);
  }
  return detected;
}

async function executeProvider(platform, url, options = {}) {
  const registry = getRegistry(platform);
  if (!registry || !registry.size) {
    throw appError('UNSUPPORTED_PLATFORM', `No providers are configured for ${platform}`, 503);
  }
  const key = `${platform}:${url}:${options.format || ''}`;
  return metadataCache.wrap(key, async () => {
    const started = Date.now();
    const result = await registry.execute({ url, format: options.format });
    logger.info('Provider resolved media', {
      platform,
      provider: result.provider,
      latencyMs: Date.now() - started,
      attempts: result.attempts.length,
    });
    return {
      ...result.data,
      provider: result.provider,
      provider_attempts: result.attempts,
      fetched_at: new Date().toISOString(),
    };
  });
}

function baseYoutubeResult(data, baseUrl, format) {
  const token = createDownloadToken({ p: 'youtube', id: data.id, k: format });
  const fileUrl = `${baseUrl}/api/download/stream/audio/${encodeURIComponent(token)}`;
  const videoUrl = `${baseUrl}/api/download/stream/video/${encodeURIComponent(token)}`;

  return {
    platform: 'youtube',
    id: data.id,
    title: data.title,
    author: data.author,
    duration: data.duration,
    thumbnail: data.thumbnail,
    format,
    mime: format === 'mp3' ? 'audio/mpeg' : 'video/mp4',
    quality: format === 'mp3' ? `${config.media.mp3Bitrate} MP3` : data.quality,
    source_format: format === 'mp3' ? 'm4a → mp3 (FFmpeg)' : 'mp4',
    download_url: format === 'mp3' ? fileUrl : videoUrl,
    stream_url: format === 'mp3' ? fileUrl : videoUrl,
    source_url: data.sourceUrl,
    expires_in: Math.floor(config.token.ttlMs / 1000),
    formats: data.formats,
    provider: data.provider,
    fetched_at: data.fetched_at,
  };
}

async function youtube(url, format, baseUrl) {
  if (!['mp3', 'mp4'].includes(format)) throw badRequest("format must be 'mp3' or 'mp4'");
  assertPlatform('youtube', url);
  const data = await executeProvider('youtube', url, { format });
  return baseYoutubeResult(data, baseUrl, format);
}

async function tiktok(url) {
  assertPlatform('tiktok', url);
  const data = await executeProvider('tiktok', url);
  return {
    ...data,
    download_url: data.video_url,
    hd: data.hd_url,
    sd: data.sd_url,
  };
}

async function twitter(url) {
  assertPlatform('twitter', url);
  const data = await executeProvider('twitter', url);
  return {
    ...data,
    download_url: data.video_urls?.[0] || data.image_urls?.[0] || null,
  };
}

async function reddit(url) {
  assertPlatform('reddit', url);
  const data = await executeProvider('reddit', url);
  return {
    ...data,
    download_url: data.media_url,
  };
}

async function pinterest(url) {
  assertPlatform('pinterest', url);
  const data = await executeProvider('pinterest', url);
  return {
    ...data,
    download_url: data.media_url,
  };
}

async function instagram(url) {
  assertPlatform('instagram', url);
  const data = await executeProvider('instagram', url);
  return { ...data, download_url: data.media_url };
}

async function facebook(url) {
  assertPlatform('facebook', url);
  const data = await executeProvider('facebook', url);
  return { ...data, download_url: data.media_url };
}

async function threads(url) {
  assertPlatform('threads', url);
  const data = await executeProvider('threads', url);
  return { ...data, download_url: data.media_url };
}

function ensureCacheDir() {
  fs.mkdirSync(config.media.cacheDir, { recursive: true });
}

async function getAudioSource(videoId) {
  const url = `https://www.youtube.com/watch?v=${videoId}`;
  const data = await executeProvider('youtube', url, { format: 'mp3' });
  if (!data.sourceUrl) throw mediaNotFound('No audio stream was available');
  return data;
}

function transcodeToMp3(sourceUrl, outputPath) {
  return new Promise((resolve, reject) => {
    const args = [
      '-hide_banner',
      '-loglevel',
      'error',
      '-y',
      '-i',
      sourceUrl,
      '-vn',
      '-acodec',
      'libmp3lame',
      '-b:a',
      config.media.mp3Bitrate,
      '-f',
      'mp3',
      outputPath,
    ];
    const child = spawn(config.media.ffmpegPath, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(upstream('Audio conversion timed out'));
    }, config.media.ffmpegTimeoutMs);

    child.stderr.on('data', (chunk) => {
      stderr = `${stderr}${chunk.toString()}`.slice(-2000);
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(upstream(`FFmpeg could not start: ${error.message}`));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) return resolve();
      reject(upstream(`Audio conversion failed${stderr ? `: ${stderr.split('\n')[0]}` : ''}`));
    });
  });
}

async function prepareMp3(videoId, force = false) {
  ensureCacheDir();
  const outputPath = path.join(config.media.cacheDir, `${videoId}.mp3`);
  if (!force) {
    try {
      const stat = await fsp.stat(outputPath);
      if (stat.size > 0 && Date.now() - stat.mtimeMs < config.media.cacheTtlMs) {
        return { filePath: outputPath, title: null, cached: true };
      }
    } catch {
      // Cache miss.
    }
  }

  if (inflightTranscodes.has(videoId)) return inflightTranscodes.get(videoId);

  const promise = (async () => {
    let data = await getAudioSource(videoId);
    const tempPath = `${outputPath}.${process.pid}.${Date.now()}.tmp`;
    try {
      await transcodeToMp3(data.sourceUrl, tempPath);
    } catch (error) {
      metadataCache.clear();
      data = await getAudioSource(videoId);
      await transcodeToMp3(data.sourceUrl, tempPath);
    }
    const stat = await fsp.stat(tempPath);
    if (!stat.size) throw upstream('The converted audio file was empty');
    if (stat.size > config.media.maxOutputBytes) throw appError('PAYLOAD_TOO_LARGE', 'The converted audio is too large');
    await fsp.rename(tempPath, outputPath);
    return { filePath: outputPath, title: data.title, cached: false };
  })().finally(() => inflightTranscodes.delete(videoId));

  inflightTranscodes.set(videoId, promise);
  return promise;
}

async function streamAudio(req, res, token) {
  const payload = verifyDownloadToken(token);
  if (payload.p !== 'youtube' || payload.k !== 'mp3') throw badRequest('The token is not valid for audio');
  const { filePath, title } = await prepareMp3(payload.id);
  const stat = await fsp.stat(filePath);
  const filename = `${sanitizeFilename(title || payload.id)}.mp3`;
  res.status(200);
  res.setHeader('Content-Type', 'audio/mpeg');
  res.setHeader('Content-Length', stat.size);
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Cache-Control', 'private, max-age=300');
  const stream = fs.createReadStream(filePath);
  stream.on('error', (error) => {
    logger.error('MP3 stream failed', { error: error.message });
    res.destroy(error);
  });
  stream.pipe(res);
}

async function streamVideo(req, res, token) {
  const payload = verifyDownloadToken(token);
  if (payload.p !== 'youtube' || payload.k !== 'mp4') throw badRequest('The token is not valid for video');
  const url = `https://www.youtube.com/watch?v=${payload.id}`;
  const data = await executeProvider('youtube', url, { format: 'mp4' });
  const range = req.headers.range;
  const upstreamResponse = await safeRequest(data.sourceUrl, {
    method: 'GET',
    headers: range ? { Range: range } : {},
    timeoutMs: 30_000,
    maxBytes: config.media.maxOutputBytes,
    responseType: 'stream',
    validateBody: false,
  });

  if (![200, 206].includes(upstreamResponse.status)) {
    throw upstream(`The video provider returned HTTP ${upstreamResponse.status}`);
  }

  res.status(upstreamResponse.status);
  res.setHeader('Content-Type', upstreamResponse.headers['content-type'] || 'video/mp4');
  for (const header of ['content-length', 'content-range', 'accept-ranges']) {
    if (upstreamResponse.headers[header]) res.setHeader(header, upstreamResponse.headers[header]);
  }
  res.setHeader('Content-Disposition', `attachment; filename="${sanitizeFilename(data.title || payload.id)}.mp4"`);
  res.setHeader('Cache-Control', 'private, max-age=300');

  let transferred = 0;
  upstreamResponse.data.on('data', (chunk) => {
    transferred += chunk.length;
    if (transferred > config.media.maxOutputBytes) {
      upstreamResponse.data.destroy(new Error('Video exceeded the maximum allowed size'));
    }
  });
  upstreamResponse.data.on('error', (error) => {
    logger.error('Video stream failed', { error: error.message });
    if (!res.headersSent) res.status(502);
    res.destroy(error);
  });
  upstreamResponse.data.pipe(res);
}

async function cleanupCache() {
  try {
    ensureCacheDir();
    const files = await fsp.readdir(config.media.cacheDir);
    const now = Date.now();
    await Promise.all(
      files.map(async (file) => {
        const full = path.join(config.media.cacheDir, file);
        try {
          const stat = await fsp.stat(full);
          if (now - stat.mtimeMs > config.media.cacheTtlMs * 2) await fsp.unlink(full);
        } catch {
          // Ignore cleanup races.
        }
      })
    );
  } catch (error) {
    logger.warn('Media cache cleanup failed', { error: error.message });
  }
}

function parseTokenVideoId(token) {
  const payload = verifyDownloadToken(token);
  return payload.id;
}

module.exports = {
  youtube,
  tiktok,
  twitter,
  reddit,
  pinterest,
  instagram,
  facebook,
  threads,
  streamAudio,
  streamVideo,
  prepareMp3,
  cleanupCache,
  metadataCache,
  parseYouTubeId,
  parseTokenVideoId,
};
