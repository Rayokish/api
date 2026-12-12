'use strict';

const config = require('../../config');
const { client } = require('../http');
const { ProviderError, ProviderRegistry } = require('../registry');
const { parseRedditId, platformFromUrl, parseUrl } = require('../../utils/url');

function assertRedditUrl(url) {
  parseUrl(url);
  if (platformFromUrl(url) !== 'reddit') {
    throw new ProviderError('INVALID_URL', 'The URL is not a Reddit URL', { status: 400 });
  }
}

function decodeHtml(value) {
  return String(value || '')
    .replace(/&amp;/g, '&')
    .replace(/&#x2F;/g, '/')
    .replace(/&quot;/g, '"');
}

function extractPost(post) {
  const video = post.secure_media?.reddit_video || post.media?.reddit_video;
  const preview = post.preview?.images?.[0]?.source?.url;
  const gallery = post.media_metadata
    ? Object.values(post.media_metadata)
        .map((item) => item?.s?.u || item?.s?.gif)
        .filter(Boolean)
    : [];
  const direct = post.url_overridden_by_dest || post.url;
  const isImage = /\.(jpe?g|png|gif|webp)(\?|$)/i.test(direct || '');
  const isVideo = /\.(mp4|webm)(\?|$)/i.test(direct || '');
  const mediaUrl = video?.fallback_url || (isVideo ? direct : null);
  const imageUrl = isImage ? direct : decodeHtml(preview) || gallery[0] || null;

  if (!mediaUrl && !imageUrl && !gallery.length) {
    throw new ProviderError('MEDIA_NOT_FOUND', 'That Reddit post contains no downloadable media', {
      status: 404,
    });
  }

  return {
    platform: 'reddit',
    mediaType: mediaUrl ? 'video' : 'image',
    id: post.id,
    title: post.title || 'Reddit post',
    author: post.author || null,
    subreddit: post.subreddit || null,
    thumbnail: decodeHtml(post.thumbnail?.startsWith('http') ? post.thumbnail : preview) || null,
    video_url: mediaUrl || null,
    image_url: imageUrl || null,
    media_url: mediaUrl || imageUrl,
    gallery: gallery.map(decodeHtml),
    formats: [
      ...(mediaUrl ? [{ format: 'mp4', quality: 'source', url: mediaUrl }] : []),
      ...(imageUrl ? [{ format: 'image', quality: 'source', url: imageUrl }] : []),
    ],
  };
}

function createPullPushProvider(endpoint) {
  const base = endpoint.replace(/\/+$/, '');
  const host = new URL(base).host;
  return {
    name: `pullpush:${host}`,
    platform: 'reddit',
    priority: 10,
    timeoutMs: 20_000,
    async execute({ url }) {
      assertRedditUrl(url);
      const id = parseRedditId(url);
      const { data, status } = await client.get(`${base}/reddit/search/submission/`, {
        params: { ids: id },
        timeout: 20_000,
        validateStatus: () => true,
      });
      const post = data?.data?.[0];
      if (status !== 200 || !post) {
        throw new ProviderError('MEDIA_NOT_FOUND', `PullPush returned HTTP ${status}`, {
          retryable: status >= 500 || status === 429,
          status: 404,
        });
      }
      return { ...extractPost(post), providerInstance: host };
    },
    async healthCheck() {
      const response = await client.get(`${base}/reddit/search/submission/`, {
        params: { ids: '1c0x0aa' },
        timeout: config.health.timeoutMs,
        validateStatus: () => true,
      });
      return response.status === 200 && Array.isArray(response.data?.data);
    },
  };
}

function createRedditJsonProvider(endpoint) {
  const base = endpoint.replace(/\/+$/, '');
  const host = new URL(base).host;
  return {
    name: `reddit-json:${host}`,
    platform: 'reddit',
    priority: 20,
    timeoutMs: 20_000,
    async execute({ url }) {
      assertRedditUrl(url);
      const id = parseRedditId(url);
      const { data, status } = await client.get(`${base}/comments/${id}.json`, {
        params: { raw_json: 1, limit: 1 },
        timeout: 20_000,
        validateStatus: () => true,
        headers: { 'User-Agent': 'GHOST-API/2.0 (public media metadata)' },
      });
      const post = Array.isArray(data) ? data?.[0]?.data?.children?.[0]?.data : null;
      if (status !== 200 || !post) {
        throw new ProviderError('MEDIA_NOT_FOUND', `Reddit returned HTTP ${status}`, {
          retryable: status >= 500 || status === 429,
          status: 404,
        });
      }
      return { ...extractPost(post), providerInstance: host };
    },
  };
}

function createRedditRegistry() {
  const providers = [];
  const [pullpush, reddit] = config.providers.reddit.endpoints;
  if (pullpush) providers.push(createPullPushProvider(pullpush));
  if (reddit) providers.push(createRedditJsonProvider(reddit));
  return new ProviderRegistry('reddit', providers);
}

module.exports = { createRedditRegistry, extractPost };
