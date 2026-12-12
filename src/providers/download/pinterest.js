'use strict';

const cheerio = require('cheerio');
const config = require('../../config');
const { ProviderError, ProviderRegistry } = require('../registry');
const { safeText } = require('../../utils/ssrf');
const { parsePinterestId, platformFromUrl, parseUrl } = require('../../utils/url');

function assertPinterestUrl(url) {
  parseUrl(url);
  if (platformFromUrl(url) !== 'pinterest') {
    throw new ProviderError('INVALID_URL', 'The URL is not a Pinterest URL', { status: 400 });
  }
}

function parsePin(html, pinId) {
  const $ = cheerio.load(html);
  const meta = (name) =>
    $(`meta[property="${name}"]`).attr('content') ||
    $(`meta[name="${name}"]`).attr('content') ||
    null;

  let imageUrl = meta('og:image');
  let videoUrl = meta('og:video') || meta('og:video:secure_url');
  let title = meta('og:title');
  let description = meta('og:description');

  $('script[type="application/ld+json"]').each((_, element) => {
    try {
      const parsed = JSON.parse($(element).text());
      const items = Array.isArray(parsed) ? parsed : [parsed];
      for (const item of items) {
        if (!title && item.headline) title = item.headline;
        if (!description && item.description) description = item.description;
        if (!imageUrl && item.image) {
          imageUrl = typeof item.image === 'string' ? item.image : item.image?.url;
        }
        if (!videoUrl && item.video) {
          videoUrl = typeof item.video === 'string' ? item.video : item.video?.contentUrl;
        }
      }
    } catch {
      // Ignore malformed JSON-LD blocks.
    }
  });

  if (!imageUrl) {
    const match = html.match(/https:\/\/i\.pinimg\.com\/[^"'\\\s]+\.(?:jpg|jpeg|png|webp)/i);
    if (match) imageUrl = match[0];
  }
  if (!videoUrl) {
    const match = html.match(/https:\/\/v1\.pinimg\.com\/[^"'\\\s]+\.mp4/i);
    if (match) videoUrl = match[0];
  }

  if (!imageUrl && !videoUrl) {
    throw new ProviderError('MEDIA_NOT_FOUND', 'No media was found on that Pinterest pin', {
      status: 404,
    });
  }

  return {
    platform: 'pinterest',
    mediaType: videoUrl ? 'video' : 'image',
    id: pinId,
    title: title || 'Pinterest pin',
    description: description || null,
    thumbnail: imageUrl || null,
    image_url: imageUrl || null,
    video_url: videoUrl || null,
    media_url: videoUrl || imageUrl,
    formats: [
      ...(videoUrl ? [{ format: 'mp4', quality: 'source', url: videoUrl }] : []),
      ...(imageUrl ? [{ format: 'image', quality: 'original', url: imageUrl }] : []),
    ],
  };
}

function createPinterestProvider() {
  return {
    name: 'pinterest:public-page',
    platform: 'pinterest',
    priority: 10,
    timeoutMs: 20_000,
    async execute({ url }) {
      assertPinterestUrl(url);
      const pinId = parsePinterestId(url);
      const response = await safeText(`https://www.pinterest.com/pin/${pinId}/`, {
        timeoutMs: 20_000,
        headers: {
          Accept: 'text/html,application/xhtml+xml',
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
        },
        maxBytes: 4 * 1024 * 1024,
      });
      if (response.status !== 200) {
        throw new ProviderError('UPSTREAM_PROVIDER_ERROR', `Pinterest returned HTTP ${response.status}`, {
          retryable: response.status >= 500,
        });
      }
      return { ...parsePin(response.text, pinId), providerInstance: 'pinterest.com' };
    },
    async healthCheck() {
      const response = await safeText('https://www.pinterest.com/', {
        timeoutMs: config.health.timeoutMs,
        maxBytes: 512 * 1024,
      });
      return response.status === 200;
    },
  };
}

function createPinterestRegistry() {
  return new ProviderRegistry('pinterest', config.providers.pinterest.enabled ? [createPinterestProvider()] : []);
}

module.exports = { createPinterestRegistry, parsePin };
