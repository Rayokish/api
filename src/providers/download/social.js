'use strict';

const cheerio = require('cheerio');
const config = require('../../config');
const { ProviderError, ProviderRegistry } = require('../registry');
const { safeText } = require('../../utils/ssrf');
const { platformFromUrl, parseUrl } = require('../../utils/url');

const BROWSER_HEADERS = {
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
};

function assertPlatform(url, platform) {
  parseUrl(url);
  if (platformFromUrl(url) !== platform) {
    throw new ProviderError('INVALID_URL', `The URL is not a ${platform} URL`, { status: 400 });
  }
}

function parseOpenGraph(html, platform, sourceUrl) {
  const $ = cheerio.load(html);
  const meta = (name) =>
    $(`meta[property="${name}"]`).attr('content') ||
    $(`meta[name="${name}"]`).attr('content') ||
    null;

  const title = meta('og:title') || $('title').first().text().trim() || `${platform} media`;
  const description = meta('og:description');
  const videoUrl = meta('og:video:secure_url') || meta('og:video:url') || meta('og:video');
  const imageUrl = meta('og:image:secure_url') || meta('og:image');
  const loginWall = /log in|login|sign in|page not found/i.test(title);

  if (!videoUrl && !imageUrl) {
    if (loginWall) {
      throw new ProviderError(
        'REQUIRES_CREDENTIALS',
        `${platform} served a login wall; configure a provider URL or use a public post`,
        { status: 502 }
      );
    }
    throw new ProviderError('MEDIA_NOT_FOUND', `No public media metadata was found on that ${platform} URL`, {
      status: 404,
    });
  }

  return {
    platform,
    mediaType: videoUrl ? 'video' : 'image',
    title,
    description: description || null,
    author: null,
    thumbnail: imageUrl || null,
    image_url: imageUrl || null,
    video_url: videoUrl || null,
    media_url: videoUrl || imageUrl,
    source_url: sourceUrl,
    formats: [
      ...(videoUrl ? [{ format: 'mp4', quality: 'source', url: videoUrl }] : []),
      ...(imageUrl ? [{ format: 'image', quality: 'source', url: imageUrl }] : []),
    ],
  };
}

function createOpenGraphProvider(platform, homepage) {
  return {
    name: `${platform}:open-graph`,
    platform,
    priority: 20,
    timeoutMs: 20_000,
    async execute({ url }) {
      assertPlatform(url, platform);
      const response = await safeText(url, {
        timeoutMs: 20_000,
        headers: BROWSER_HEADERS,
        maxBytes: 3 * 1024 * 1024,
      });
      if (response.status >= 400) {
        throw new ProviderError('MEDIA_NOT_FOUND', `${platform} returned HTTP ${response.status}`, {
          status: 404,
        });
      }
      return { ...parseOpenGraph(response.text, platform, url), providerInstance: platform };
    },
    async healthCheck() {
      const response = await safeText(homepage, {
        timeoutMs: config.health.timeoutMs,
        headers: BROWSER_HEADERS,
        maxBytes: 256 * 1024,
      });
      return response.status < 500;
    },
  };
}

function createConfiguredProvider(platform, providerUrl) {
  if (!providerUrl) return null;
  const base = providerUrl.replace(/\/+$/, '');
  return {
    name: `${platform}:configured`,
    platform,
    priority: 5,
    timeoutMs: 20_000,
    async execute({ url }) {
      assertPlatform(url, platform);
      const separator = base.includes('?') ? '&' : '?';
      const response = await safeText(`${base}${separator}url=${encodeURIComponent(url)}`, {
        timeoutMs: 20_000,
        headers: { Accept: 'application/json' },
        maxBytes: 2 * 1024 * 1024,
      });
      let data;
      try {
        data = JSON.parse(response.text);
      } catch {
        throw new ProviderError('UPSTREAM_PROVIDER_ERROR', 'The configured provider did not return JSON');
      }
      const result = data.result || data.data || data;
      const videoUrl = result.video_url || result.video || result.download_url || null;
      const imageUrl = result.image_url || result.image || result.thumbnail || null;
      if (!videoUrl && !imageUrl) {
        throw new ProviderError('MEDIA_NOT_FOUND', 'The configured provider returned no media', {
          status: 404,
        });
      }
      return {
        platform,
        mediaType: videoUrl ? 'video' : 'image',
        title: result.title || `${platform} media`,
        description: result.description || null,
        author: result.author || result.username || null,
        thumbnail: result.thumbnail || imageUrl || null,
        video_url: videoUrl,
        image_url: imageUrl,
        media_url: videoUrl || imageUrl,
        formats: [
          ...(videoUrl ? [{ format: 'mp4', quality: 'source', url: videoUrl }] : []),
          ...(imageUrl ? [{ format: 'image', quality: 'source', url: imageUrl }] : []),
        ],
        providerInstance: new URL(base).host,
      };
    },
  };
}

function createFacebookPluginProvider() {
  return {
    name: 'facebook:plugin',
    platform: 'facebook',
    priority: 10,
    timeoutMs: 20_000,
    async execute({ url }) {
      assertPlatform(url, 'facebook');
      const plugin = `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(url)}`;
      const response = await safeText(plugin, {
        timeoutMs: 20_000,
        headers: BROWSER_HEADERS,
        maxBytes: 2 * 1024 * 1024,
      });
      const hd = response.text.match(/"hd_src":"([^"]+)"/)?.[1]?.replace(/\\\//g, '/');
      const sd = response.text.match(/"sd_src":"([^"]+)"/)?.[1]?.replace(/\\\//g, '/');
      if (!hd && !sd) {
        throw new ProviderError(
          'REQUIRES_CREDENTIALS',
          'Facebook did not expose a public video URL; configure FACEBOOK_PROVIDER_URL',
          { status: 502 }
        );
      }
      const videoUrl = (hd || sd).replace(/\\u0025/g, '%');
      return {
        platform: 'facebook',
        mediaType: 'video',
        title: 'Facebook video',
        thumbnail: null,
        video_url: videoUrl,
        hd_url: hd || null,
        sd_url: sd || null,
        media_url: videoUrl,
        formats: [
          ...(hd ? [{ format: 'mp4', quality: 'HD', url: hd }] : []),
          ...(sd ? [{ format: 'mp4', quality: 'SD', url: sd }] : []),
        ],
        providerInstance: 'facebook.com',
      };
    },
  };
}

function createInstagramRegistry() {
  const providers = [
    createConfiguredProvider('instagram', config.providers.instagram.providerUrl),
    createOpenGraphProvider('instagram', 'https://www.instagram.com/'),
  ].filter(Boolean);
  return new ProviderRegistry('instagram', providers);
}

function createFacebookRegistry() {
  const providers = [
    createConfiguredProvider('facebook', config.providers.facebook.providerUrl),
    createFacebookPluginProvider(),
    createOpenGraphProvider('facebook', 'https://www.facebook.com/'),
  ].filter(Boolean);
  return new ProviderRegistry('facebook', providers);
}

function createThreadsRegistry() {
  const providers = config.providers.threads.enabled
    ? [createOpenGraphProvider('threads', 'https://www.threads.net/')]
    : [];
  return new ProviderRegistry('threads', providers);
}

module.exports = {
  createInstagramRegistry,
  createFacebookRegistry,
  createThreadsRegistry,
  parseOpenGraph,
};
