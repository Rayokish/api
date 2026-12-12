'use strict';

const config = require('../../config');
const { client } = require('../http');
const { ProviderError, ProviderRegistry } = require('../registry');
const { parseUrl, platformFromUrl } = require('../../utils/url');

function assertTikTokUrl(url) {
  parseUrl(url);
  if (platformFromUrl(url) !== 'tiktok') {
    throw new ProviderError('INVALID_URL', 'The URL is not a TikTok URL', { status: 400 });
  }
}

function createTikWMProvider(endpoint) {
  const base = endpoint.endsWith('/') ? endpoint : `${endpoint}/`;
  const host = new URL(base).host;

  return {
    name: `tikwm:${host}`,
    platform: 'tiktok',
    priority: 10,
    timeoutMs: 20_000,
    async execute({ url }) {
      assertTikTokUrl(url);
      const { data, status } = await client.get(base, {
        params: { url, hd: 1 },
        timeout: 20_000,
        validateStatus: () => true,
      });

      if (status !== 200 || !data) {
        throw new ProviderError('UPSTREAM_PROVIDER_ERROR', `TikWM returned HTTP ${status}`, {
          retryable: status >= 500 || status === 429,
        });
      }
      if (Number(data.code) !== 0 || !data.data) {
        const message = data.msg || 'TikWM could not parse that TikTok URL';
        const retryable = /busy|try again|rate/i.test(message);
        throw new ProviderError(
          /parse|url/i.test(message) ? 'INVALID_URL' : 'MEDIA_NOT_FOUND',
          message,
          { retryable, status: 404 }
        );
      }

      const media = data.data;
      const videoUrl = media.hdplay || media.play;
      if (!videoUrl) {
        throw new ProviderError('MEDIA_NOT_FOUND', 'TikWM returned no video URL', { status: 404 });
      }

      return {
        platform: 'tiktok',
        mediaType: 'video',
        id: media.id || null,
        title: media.title || 'TikTok video',
        author: media.author?.unique_id || media.author?.nickname || null,
        duration: Number(media.duration || 0) || null,
        thumbnail: media.cover || null,
        video_url: videoUrl,
        hd_url: media.hdplay || null,
        sd_url: media.play || null,
        audio_url: media.music || null,
        formats: [
          ...(media.hdplay ? [{ format: 'mp4', quality: 'HD', url: media.hdplay }] : []),
          ...(media.play ? [{ format: 'mp4', quality: 'SD', url: media.play }] : []),
          ...(media.music ? [{ format: 'mp3', quality: 'audio', url: media.music }] : []),
        ],
        providerInstance: host,
      };
    },
    async healthCheck() {
      const response = await client.get(base, {
        timeout: config.health.timeoutMs,
        validateStatus: () => true,
      });
      return response.status < 500 && response.data && typeof response.data.code !== 'undefined';
    },
  };
}

function createTikTokRegistry() {
  const providers = config.providers.tiktok.endpoints.map(createTikWMProvider);
  return new ProviderRegistry('tiktok', providers);
}

module.exports = { createTikTokRegistry, createTikWMProvider };
