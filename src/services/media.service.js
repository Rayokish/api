'use strict';

const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const sharp = require('sharp');
const config = require('../config');
const { safeRequest, safeText } = require('../utils/ssrf');
const { validatePublicUrl } = require('../utils/url');
const { badRequest, upstream, appError, mediaNotFound } = require('../utils/errors');

const MIME_EXT = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/avif': 'avif',
  'image/svg+xml': 'svg',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
  'audio/mpeg': 'mp3',
  'audio/mp4': 'm4a',
  'audio/aac': 'aac',
  'audio/ogg': 'ogg',
  'audio/wav': 'wav',
};

function kindFromMime(mime = '') {
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  if (mime.includes('json')) return 'json';
  if (mime.includes('html')) return 'html';
  if (mime.includes('text/')) return 'text';
  if (mime.includes('pdf')) return 'document';
  return 'unknown';
}

function extensionFromMime(mime = '', fallback = null) {
  return MIME_EXT[mime.split(';')[0].trim().toLowerCase()] || fallback;
}

function contentLength(headers) {
  const value = Number(headers['content-length']);
  return Number.isFinite(value) ? value : null;
}

async function inspect(urlValue) {
  const url = validatePublicUrl(urlValue);
  let response = await safeRequest(url.toString(), {
    method: 'HEAD',
    timeoutMs: 12_000,
    maxBytes: 64 * 1024,
  });

  if (response.status === 405 || response.status === 501 || !response.headers['content-type']) {
    response = await safeRequest(url.toString(), {
      method: 'GET',
      headers: { Range: 'bytes=0-0' },
      timeoutMs: 12_000,
      maxBytes: 64 * 1024,
    });
  }

  const mime = String(response.headers['content-type'] || '').split(';')[0].trim() || 'application/octet-stream';
  const length = contentLength(response.headers);
  return {
    url: url.toString(),
    final_url: response.url,
    status: response.status,
    reachable: response.status >= 200 && response.status < 400,
    content_type: mime,
    kind: kindFromMime(mime),
    extension: extensionFromMime(mime),
    content_length: length,
    content_length_human: length === null ? null : formatBytes(length),
    accepts_ranges: response.headers['accept-ranges'] || null,
    last_modified: response.headers['last-modified'] || null,
    etag: response.headers.etag || null,
  };
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes)) return null;
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index += 1;
  }
  return `${value.toFixed(index === 0 ? 0 : 2)} ${units[index]}`;
}

async function downloadToTemp(url, maxBytes = 20 * 1024 * 1024) {
  const response = await safeRequest(url, {
    method: 'GET',
    timeoutMs: 25_000,
    maxBytes,
  });
  if (response.status >= 400) throw mediaNotFound(`The media host returned HTTP ${response.status}`);
  const buffer = Buffer.isBuffer(response.data) ? response.data : Buffer.from(response.data || '');
  if (!buffer.length) throw mediaNotFound('The media file was empty');
  if (buffer.length > maxBytes) throw appError('PAYLOAD_TOO_LARGE', 'The media file is too large to inspect');
  const file = path.join(os.tmpdir(), `ghost-media-${Date.now()}-${Math.random().toString(16).slice(2)}`);
  await fs.writeFile(file, buffer);
  return { file, buffer, contentType: String(response.headers['content-type'] || '').split(';')[0] };
}

function probeFile(file) {
  return new Promise((resolve) => {
    const child = spawn(config.media.ffmpegPath, ['-hide_banner', '-i', file], {
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    let stderr = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), 20_000);
    child.stderr.on('data', (chunk) => {
      stderr = `${stderr}${chunk.toString()}`.slice(-12_000);
    });
    child.on('close', () => {
      clearTimeout(timer);
      const durationMatch = stderr.match(/Duration:\s*(\d+):(\d+):(\d+\.?\d*)/);
      const duration = durationMatch
        ? Number(durationMatch[1]) * 3600 + Number(durationMatch[2]) * 60 + Number(durationMatch[3])
        : null;
      const bitrateMatch = stderr.match(/bitrate:\s*(\d+)\s*kb\/s/);
      const videoMatch = stderr.match(/Video:\s*([^,\n]+).*?(\d{2,5})x(\d{2,5})/);
      const audioMatch = stderr.match(/Audio:\s*([^,\n]+)/);
      const fpsMatch = stderr.match(/(\d+(?:\.\d+)?)\s*fps/);
      resolve({
        duration_seconds: duration,
        duration: duration ? new Date(duration * 1000).toISOString().substring(11, 19) : null,
        bitrate_kbps: bitrateMatch ? Number(bitrateMatch[1]) : null,
        video_codec: videoMatch ? videoMatch[1].trim() : null,
        width: videoMatch ? Number(videoMatch[2]) : null,
        height: videoMatch ? Number(videoMatch[3]) : null,
        fps: fpsMatch ? Number(fpsMatch[1]) : null,
        audio_codec: audioMatch ? audioMatch[1].trim() : null,
      });
    });
    child.on('error', () => resolve({ duration_seconds: null }));
  });
}

async function metadata(urlValue) {
  const info = await inspect(urlValue);
  if (info.kind === 'image') {
    const downloaded = await downloadToTemp(info.final_url, 15 * 1024 * 1024);
    try {
      const image = await sharp(downloaded.buffer, { limitInputPixels: 40_000_000 }).metadata();
      return {
        ...info,
        image: {
          format: image.format,
          width: image.width,
          height: image.height,
          space: image.space,
          channels: image.channels,
          has_alpha: image.hasAlpha,
          density: image.density || null,
          orientation: image.orientation || null,
        },
      };
    } finally {
      await fs.unlink(downloaded.file).catch(() => {});
    }
  }

  if (info.kind === 'video' || info.kind === 'audio') {
    if (info.content_length && info.content_length > 25 * 1024 * 1024) {
      throw appError(
        'PAYLOAD_TOO_LARGE',
        'The media file is larger than the 25 MB probe limit; use the content-type and size fields instead'
      );
    }
    const downloaded = await downloadToTemp(info.final_url, 25 * 1024 * 1024);
    try {
      const probed = await probeFile(downloaded.file);
      return { ...info, media: probed };
    } finally {
      await fs.unlink(downloaded.file).catch(() => {});
    }
  }

  return info;
}

async function thumbnail(urlValue, sizeValue = 512) {
  const size = Math.min(Math.max(Number(sizeValue) || 512, 64), 1280);
  const info = await inspect(urlValue);
  if (info.kind === 'image') {
    const downloaded = await downloadToTemp(info.final_url, 15 * 1024 * 1024);
    try {
      const buffer = await sharp(downloaded.buffer, { limitInputPixels: 40_000_000 })
        .resize(size, size, { fit: 'inside', withoutEnlargement: true })
        .png()
        .toBuffer();
      return { buffer, contentType: 'image/png', extension: 'png', source: info };
    } finally {
      await fs.unlink(downloaded.file).catch(() => {});
    }
  }

  if (info.kind !== 'video') throw badRequest('Thumbnail generation supports image and video URLs');

  const downloaded = await downloadToTemp(info.final_url, 25 * 1024 * 1024);
  try {
    const buffer = await new Promise((resolve, reject) => {
      const child = spawn(
        config.media.ffmpegPath,
        [
          '-hide_banner',
          '-loglevel',
          'error',
          '-ss',
          '1',
          '-i',
          downloaded.file,
          '-frames:v',
          '1',
          '-vf',
          `scale=${size}:-1`,
          '-f',
          'image2pipe',
          '-vcodec',
          'png',
          'pipe:1',
        ],
        { stdio: ['ignore', 'pipe', 'pipe'] }
      );
      const chunks = [];
      let total = 0;
      let stderr = '';
      const timer = setTimeout(() => child.kill('SIGKILL'), 25_000);
      child.stdout.on('data', (chunk) => {
        total += chunk.length;
        if (total > 6 * 1024 * 1024) {
          child.kill('SIGKILL');
          return reject(appError('PAYLOAD_TOO_LARGE', 'The generated thumbnail was too large'));
        }
        chunks.push(chunk);
      });
      child.stderr.on('data', (chunk) => {
        stderr = `${stderr}${chunk.toString()}`.slice(-1000);
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        if (code === 0 && chunks.length) return resolve(Buffer.concat(chunks));
        return reject(upstream(`Could not generate a video thumbnail${stderr ? `: ${stderr.split('\n')[0]}` : ''}`));
      });
      child.on('error', (error) => {
        clearTimeout(timer);
        reject(upstream(`FFmpeg could not start: ${error.message}`));
      });
    });
    return { buffer, contentType: 'image/png', extension: 'png', source: info };
  } finally {
    await fs.unlink(downloaded.file).catch(() => {});
  }
}

module.exports = { inspect, metadata, thumbnail, formatBytes, kindFromMime, extensionFromMime, probeFile };
