'use strict';

const config = require('../../config');
const { client } = require('../http');
const { ProviderError, ProviderRegistry } = require('../registry');
const { parseTweetId, platformFromUrl, parseUrl } = require('../../utils/url');

function assertTwitterUrl(url) {
  parseUrl(url);
  if (platformFromUrl(url) !== 'twitter') {
    throw new ProviderError('INVALID_URL', 'The URL is not an X/Twitter URL', { status: 400 });
  }
}

function createFxTwitterProvider(endpoint) {
  const base = endpoint.replace(/\/+$/, '');
  const host = new URL(base).host;
  return {
    name: `fxtwitter:${host}`,
    platform: 'twitter',
    priority: 10,
    timeoutMs: 20_000,
    async execute({ url }) {
      assertTwitterUrl(url);
      const id = parseTweetId(url);
      const { data, status } = await client.get(`${base}/status/${id}`, {
        timeout: 20_000,
        validateStatus: () => true,
      });
      if (status !== 200 || !data?.tweet) {
        throw new ProviderError('MEDIA_NOT_FOUND', `FxTwitter returned HTTP ${status}`, {
          retryable: status >= 500 || status === 429,
          status: 404,
        });
      }
      const tweet = data.tweet;
      const media = tweet.media || {};
      const videos = (media.videos || [])
        .map((video) => ({
          url: video.url,
          type: video.type || 'video/mp4',
          width: video.width,
          height: video.height,
          duration: video.duration,
        }))
        .filter((video) => video.url);
      const images = (media.photos || []).map((photo) => photo.url).filter(Boolean);

      if (!videos.length && !images.length) {
        throw new ProviderError('MEDIA_NOT_FOUND', 'That post contains no downloadable media', {
          status: 404,
        });
      }

      return {
        platform: 'twitter',
        mediaType: videos.length ? 'video' : 'image',
        id,
        title: tweet.text || 'X post',
        author: tweet.author?.screen_name || null,
        thumbnail: videos[0]?.thumbnail_url || images[0] || null,
        video_urls: videos.map((video) => video.url),
        image_urls: images,
        formats: [
          ...videos.map((video) => ({
            format: 'mp4',
            quality: video.height ? `${video.height}p` : 'video',
            url: video.url,
          })),
          ...images.map((image) => ({ format: 'image', quality: 'original', url: image })),
        ],
        providerInstance: host,
      };
    },
    async healthCheck() {
      const response = await client.get(`${base}/status/20`, {
        timeout: config.health.timeoutMs,
        validateStatus: () => true,
      });
      return response.status === 200 && Boolean(response.data?.tweet || response.data?.code === 200);
    },
  };
}

function createVxTwitterProvider(endpoint) {
  const base = endpoint.replace(/\/+$/, '');
  const host = new URL(base).host;
  return {
    name: `vxtwitter:${host}`,
    platform: 'twitter',
    priority: 20,
    timeoutMs: 20_000,
    async execute({ url }) {
      assertTwitterUrl(url);
      const id = parseTweetId(url);
      const { data, status } = await client.get(`${base}/Twitter/status/${id}`, {
        timeout: 20_000,
        validateStatus: () => true,
      });
      if (status !== 200 || !data) {
        throw new ProviderError('MEDIA_NOT_FOUND', `VxTwitter returned HTTP ${status}`, {
          retryable: status >= 500,
          status: 404,
        });
      }
      const urls = Array.isArray(data.mediaURLs) ? data.mediaURLs.filter(Boolean) : [];
      const images = (data.media_extended || [])
        .filter((item) => item.type === 'image' && item.url)
        .map((item) => item.url);
      if (!urls.length && !images.length) {
        throw new ProviderError('MEDIA_NOT_FOUND', 'That post contains no downloadable media', {
          status: 404,
        });
      }
      return {
        platform: 'twitter',
        mediaType: urls.length ? 'video' : 'image',
        id,
        title: data.text || 'X post',
        author: data.user_screen_name || null,
        thumbnail: data.media_extended?.[0]?.thumbnail_url || images[0] || null,
        video_urls: urls,
        image_urls: images,
        formats: urls.map((mediaUrl) => ({ format: 'mp4', quality: 'video', url: mediaUrl })),
        providerInstance: host,
      };
    },
  };
}

function createTwitterRegistry() {
  const [fx, vx] = config.providers.twitter.endpoints;
  const providers = [];
  if (fx) providers.push(createFxTwitterProvider(fx));
  if (vx) providers.push(createVxTwitterProvider(vx));
  return new ProviderRegistry('twitter', providers);
}

module.exports = { createTwitterRegistry, createFxTwitterProvider };
