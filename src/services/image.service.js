'use strict';

const sharp = require('sharp');
const { safeRequest } = require('../utils/ssrf');
const { validatePublicUrl } = require('../utils/url');
const { badRequest, mediaNotFound, appError } = require('../utils/errors');

const MAX_INPUT = 12 * 1024 * 1024;
const FORMATS = ['jpeg', 'png', 'webp', 'avif'];
const MIME = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  avif: 'image/avif',
};

async function load(urlValue) {
  const url = validatePublicUrl(urlValue);
  const response = await safeRequest(url.toString(), {
    method: 'GET',
    timeoutMs: 20_000,
    maxBytes: MAX_INPUT,
    headers: { Accept: 'image/*' },
  });
  if (response.status >= 400) throw mediaNotFound(`The image host returned HTTP ${response.status}`);
  const contentType = String(response.headers['content-type'] || '').split(';')[0];
  if (contentType && !contentType.startsWith('image/')) {
    throw badRequest(`The URL returned ${contentType}, not an image`);
  }
  const buffer = Buffer.isBuffer(response.data) ? response.data : Buffer.from(response.data || []);
  if (!buffer.length) throw mediaNotFound('The image file was empty');
  if (buffer.length > MAX_INPUT) throw appError('PAYLOAD_TOO_LARGE', 'The image is too large');
  return { buffer, contentType, url: url.toString() };
}

function pipeline(buffer) {
  return sharp(buffer, { limitInputPixels: 40_000_000, failOn: 'none' });
}

async function info(urlValue) {
  const loaded = await load(urlValue);
  const meta = await pipeline(loaded.buffer).metadata();
  return {
    url: loaded.url,
    content_type: loaded.contentType,
    bytes: loaded.buffer.length,
    format: meta.format,
    width: meta.width,
    height: meta.height,
    space: meta.space,
    channels: meta.channels,
    has_alpha: meta.hasAlpha,
    density: meta.density || null,
    orientation: meta.orientation || null,
    pages: meta.pages || 1,
  };
}

function parseQuality(value, fallback = 80) {
  const quality = Number(value);
  if (!Number.isFinite(quality)) return fallback;
  return Math.min(Math.max(Math.round(quality), 1), 100);
}

async function compress(urlValue, qualityValue = 80, formatValue = 'jpeg') {
  const format = FORMATS.includes(formatValue) ? formatValue : 'jpeg';
  const quality = parseQuality(qualityValue);
  const loaded = await load(urlValue);
  let builder = pipeline(loaded.buffer).rotate();
  builder = format === 'jpeg'
    ? builder.flatten({ background: '#ffffff' }).jpeg({ quality, mozjpeg: true })
    : builder[format]({ quality });
  const buffer = await builder.toBuffer();
  return {
    buffer,
    contentType: MIME[format],
    extension: format === 'jpeg' ? 'jpg' : format,
    bytes: buffer.length,
    original_bytes: loaded.buffer.length,
    quality,
    format,
  };
}

async function convert(urlValue, formatValue = 'webp') {
  if (!FORMATS.includes(formatValue)) throw badRequest(`format must be one of: ${FORMATS.join(', ')}`);
  return compress(urlValue, 90, formatValue);
}

async function resize(urlValue, { width, height, fit = 'inside' } = {}) {
  const w = width ? Math.min(Math.max(Number(width), 1), 4096) : null;
  const h = height ? Math.min(Math.max(Number(height), 1), 4096) : null;
  if (!w && !h) throw badRequest('Provide width and/or height');
  if (!['cover', 'contain', 'inside', 'outside', 'fill'].includes(fit)) {
    throw badRequest('fit must be cover, contain, inside, outside, or fill');
  }
  const loaded = await load(urlValue);
  const buffer = await pipeline(loaded.buffer)
    .rotate()
    .resize(w, h, { fit, withoutEnlargement: fit !== 'fill' })
    .toBuffer();
  const meta = await sharp(buffer).metadata();
  return {
    buffer,
    contentType: MIME[meta.format] || 'image/png',
    extension: meta.format === 'jpeg' ? 'jpg' : meta.format,
    width: meta.width,
    height: meta.height,
    bytes: buffer.length,
    source: { width: null, height: null, bytes: loaded.buffer.length },
  };
}

async function thumbnail(urlValue, sizeValue = 256) {
  const size = Math.min(Math.max(Number(sizeValue) || 256, 32), 1024);
  const loaded = await load(urlValue);
  const buffer = await pipeline(loaded.buffer)
    .rotate()
    .resize(size, size, { fit: 'cover', position: 'centre' })
    .png()
    .toBuffer();
  return {
    buffer,
    contentType: 'image/png',
    extension: 'png',
    size,
    bytes: buffer.length,
    original_bytes: loaded.buffer.length,
  };
}

module.exports = { info, compress, convert, resize, thumbnail, load };
