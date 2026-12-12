'use strict';

const config = require('../../config');
const { client } = require('../http');
const { ProviderError } = require('../registry');
const { parseYouTubeId } = require('../../utils/url');

function normalizeInstance(value) {
  return String(value).replace(/\/+$/, '');
}

function pickAudio(adaptiveFormats = []) {
  const audio = adaptiveFormats
    .filter((format) => String(format.type || '').startsWith('audio/') && format.url)
    .map((format) => ({
      ...format,
      itag: Number(format.itag),
      bitrate: Number(format.bitrate || 0),
    }));
  if (!audio.length) return null;
  const preferred = config.providers.youtube.preferredAudioItags;
  for (const itag of preferred) {
    const match = audio.find((format) => format.itag === itag);
    if (match) return match;
  }
  return audio.sort((a, b) => b.bitrate - a.bitrate)[0];
}

function pickVideo(formatStreams = [], adaptiveFormats = []) {
  const muxed = formatStreams
    .filter((format) => format.url && String(format.type || '').includes('video/mp4'))
    .map((format) => ({ ...format, height: Number(format.resolution?.split('x')?.[1] || 0) }));
  if (muxed.length) {
    return muxed
      .filter((format) => !format.height || format.height <= 1080)
      .sort((a, b) => (b.height || 0) - (a.height || 0))[0];
  }
  const adaptive = adaptiveFormats
    .filter((format) => String(format.type || '').startsWith('video/mp4') && format.url)
    .map((format) => ({ ...format, height: Number(format.height || 0) }));
  return adaptive.sort((a, b) => b.height - a.height)[0] || null;
}

function createInvidiousProvider(instance) {
  const base = normalizeInstance(instance);
  const host = new URL(base).host;

  return {
    name: `invidious:${host}`,
    platform: 'youtube',
    priority: 10,
    timeoutMs: 20_000,
    async execute({ url, format }) {
      const videoId = parseYouTubeId(url);
      const { data, status } = await client.get(`${base}/api/v1/videos/${videoId}`, {
        timeout: 20_000,
        validateStatus: () => true,
      });

      if (status !== 200 || !data || !data.title) {
        throw new ProviderError(
          status === 404 ? 'MEDIA_NOT_FOUND' : 'UPSTREAM_PROVIDER_ERROR',
          `Invidious returned HTTP ${status}`,
          { retryable: status >= 500 || status === 429, status: 502 }
        );
      }

      const audio = pickAudio(data.adaptiveFormats);
      const video = pickVideo(data.formatStreams, data.adaptiveFormats);

      if (format === 'mp3' && !audio) {
        throw new ProviderError(
          'UPSTREAM_FORMAT_UNAVAILABLE',
          'This instance returned no audio-only stream',
          { retryable: true }
        );
      }
      if (format === 'mp4' && !video) {
        throw new ProviderError(
          'UPSTREAM_FORMAT_UNAVAILABLE',
          'This instance returned no muxed video stream',
          { retryable: true }
        );
      }

      const source = format === 'mp3' ? audio : video;

      return {
        platform: 'youtube',
        mediaType: format === 'mp3' ? 'audio' : 'video',
        id: videoId,
        title: data.title,
        author: data.author || null,
        duration: Number(data.lengthSeconds || 0) || null,
        thumbnail:
          data.videoThumbnails?.find((item) => item.quality === 'maxresdefault')?.url ||
          data.videoThumbnails?.[0]?.url ||
          null,
        sourceUrl: source.url,
        sourceMime: source.type || (format === 'mp3' ? 'audio/mp4' : 'video/mp4'),
        quality: format === 'mp4' ? video.resolution || `${video.height}p` : null,
        audioBitrate: audio?.bitrate || null,
        hasAudio: format === 'mp4' ? Boolean(video?.audioQuality || video?.resolution) : true,
        formats: [
          ...(audio
            ? [{ format: 'm4a', quality: `${Math.round((audio.bitrate || 0) / 1000)}kbps`, mime: audio.type }]
            : []),
          ...(video
            ? [{ format: 'mp4', quality: video.resolution || `${video.height}p`, mime: video.type }]
            : []),
        ],
        providerInstance: host,
      };
    },
    async healthCheck() {
      const response = await client.get(`${base}/api/v1/videos/dQw4w9WgXcQ`, {
        timeout: config.health.timeoutMs,
        validateStatus: () => true,
        params: { fields: 'title' },
      });
      return response.status === 200 && Boolean(response.data?.title);
    },
  };
}

function createYouTubeRegistry() {
  const providers = config.providers.youtube.invidiousInstances.map(createInvidiousProvider);
  const { ProviderRegistry } = require('../registry');
  return new ProviderRegistry('youtube', providers);
}

module.exports = { createYouTubeRegistry, createInvidiousProvider, pickAudio, pickVideo };
