'use strict';

const cheerio = require('cheerio');
const config = require('../config');
const { client } = require('./http');
const { ProviderError, ProviderRegistry } = require('./registry');

const BASE = 'https://en.ephoto360.com';

const EFFECTS = {
  deadpool: {
    name: 'Deadpool Logo',
    path: '/create-text-effects-in-the-style-of-the-deadpool-logo-818.html',
  },
  'comic-3d': {
    name: '3D Comic Style',
    path: '/create-online-3d-comic-style-text-effects-817.html',
  },
  'dragon-ball': {
    name: 'Dragon Ball Style',
    path: '/create-dragon-ball-style-text-effects-online-809.html',
  },
  'silver-3d': {
    name: 'Glossy Silver 3D',
    path: '/create-glossy-silver-3d-text-effect-online-802.html',
  },
  'colorful-neon': {
    name: 'Colorful Neon',
    path: '/create-colorful-neon-light-text-effects-online-797.html',
  },
};

function extractImage(html, effect) {
  const $ = cheerio.load(html);
  const candidates = [];
  $('a.btn-download, a.download, a[download], #download, .download').each((_, element) => {
    const href = $(element).attr('href');
    if (href) candidates.push(href);
  });
  $('img').each((_, element) => {
    const src = $(element).attr('src');
    if (src && /\/uploads\//.test(src)) candidates.push(src);
  });

  const absolute = candidates
    .map((value) => {
      try {
        return new URL(value, BASE).toString();
      } catch {
        return null;
      }
    })
    .filter(Boolean);

  const generated = absolute.find((value) => {
    if (!/\.(png|jpe?g|webp)(\?|$)/i.test(value)) return false;
    return !/_a0e80\.(jpg|jpeg|png)$/i.test(value) && !value.includes('effect');
  });
  if (generated) return generated;

  const jsonMatch = html.match(/"(?:image|image_url|download_url)"\s*:\s*"(https?:\\?\/\\?\/[^"]+)"/i);
  if (jsonMatch) return jsonMatch[1].replace(/\\\//g, '/');

  const regex = html.match(/https:\/\/en\.ephoto360\.com\/uploads\/[^"'\s]+\.(?:png|jpe?g|webp)/gi) || [];
  return regex.find((value) => !/_a0e80\.(jpg|jpeg|png)$/i.test(value)) || null;
}

function createEphotoProvider(effectKey) {
  const effect = EFFECTS[effectKey];
  const pageUrl = `${BASE}${effect.path}`;

  return {
    name: `ephoto360:${effectKey}`,
    platform: 'ephoto',
    priority: 10,
    timeoutMs: config.providers.ephoto.timeoutMs,
    async execute({ text }) {
      const page = await client.get(pageUrl, {
        timeout: config.providers.ephoto.timeoutMs,
        headers: {
          Accept: 'text/html,application/xhtml+xml',
          Referer: BASE,
        },
        validateStatus: () => true,
      });
      if (page.status !== 200) {
        throw new ProviderError('UPSTREAM_PROVIDER_ERROR', `ePhoto360 returned HTTP ${page.status}`, {
          retryable: page.status >= 500,
        });
      }

      const $ = cheerio.load(page.data);
      const token = $('input[name="token"]').attr('value');
      const buildServer = $('input[name="build_server"]').attr('value');
      const buildServerId = $('input[name="build_server_id"]').attr('value');
      if (!token) {
        throw new ProviderError('UPSTREAM_PROVIDER_ERROR', 'ePhoto360 did not issue a form token');
      }

      const form = new URLSearchParams();
      form.append('text[]', text);
      form.append('token', token);
      if (buildServer) form.append('build_server', buildServer);
      if (buildServerId) form.append('build_server_id', buildServerId);
      form.append('submit', 'GO');
      form.append('x', '0');
      form.append('w', '0');

      const response = await client.post(pageUrl, form.toString(), {
        timeout: config.providers.ephoto.timeoutMs,
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Referer: pageUrl,
          Origin: BASE,
          'X-Requested-With': 'XMLHttpRequest',
          Accept: 'text/html,application/json;q=0.9,*/*;q=0.8',
        },
        validateStatus: () => true,
        maxRedirects: 2,
      });

      if (response.status !== 200) {
        throw new ProviderError('UPSTREAM_PROVIDER_ERROR', `ePhoto360 generation returned HTTP ${response.status}`, {
          retryable: response.status >= 500,
        });
      }

      const body = typeof response.data === 'string' ? response.data : JSON.stringify(response.data);
      const imageUrl = extractImage(body, effectKey);
      if (!imageUrl) {
        throw new ProviderError(
          'GENERATION_FAILED',
          'ePhoto360 did not return a generated image; the upstream effect may be unavailable',
          { status: 502 }
        );
      }

      return {
        effect: effect.name,
        effect_key: effectKey,
        text,
        image_url: imageUrl,
        providerInstance: 'en.ephoto360.com',
      };
    },
    async healthCheck() {
      const response = await client.get(pageUrl, {
        timeout: config.health.timeoutMs,
        validateStatus: () => true,
      });
      return response.status === 200 && String(response.data).includes('name="token"');
    },
  };
}

function createEphotoRegistry(effectKey) {
  return new ProviderRegistry(`ephoto:${effectKey}`, [createEphotoProvider(effectKey)]);
}

function listEffects() {
  return Object.entries(EFFECTS).map(([key, effect]) => ({
    key,
    name: effect.name,
    endpoint: `/api/ephoto/text-effect/${key}?text=`,
  }));
}

module.exports = { EFFECTS, createEphotoRegistry, createEphotoProvider, listEffects, extractImage };
