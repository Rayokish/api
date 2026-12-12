'use strict';

const net = require('net');
const { invalidUrl, forbidden, badRequest } = require('./errors');
const config = require('../config');

function parseUrl(value) {
  if (typeof value !== 'string' || !value.trim()) {
    throw invalidUrl('The url query parameter is required');
  }
  let parsed;
  try {
    parsed = new URL(value.trim());
  } catch {
    throw invalidUrl('The url query parameter is not a valid URL');
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw invalidUrl('Only http and https URLs are supported');
  }
  if (parsed.username || parsed.password) {
    throw invalidUrl('URLs containing credentials are not supported');
  }
  if (!parsed.hostname) throw invalidUrl('The URL must include a hostname');
  return parsed;
}

function isPrivateIp(ip) {
  if (!net.isIP(ip)) return false;

  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    const [a, b, c] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
    if (a === 198 && (b === 18 || b === 19)) return true;
    if (a === 198 && b === 51 && c === 100) return true;
    if (a === 203 && b === 0 && c === 113) return true;
    if (a >= 224) return true;
    return false;
  }

  const normalized = ip.toLowerCase();
  if (normalized === '::1' || normalized === '::') return true;
  if (normalized.startsWith('fe80:')) return true;
  if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true;
  if (normalized.startsWith('ff')) return true;
  if (normalized.startsWith('::ffff:')) {
    return isPrivateIp(normalized.slice('::ffff:'.length));
  }
  return false;
}

function assertAllowedPort(parsed) {
  const port = parsed.port
    ? Number(parsed.port)
    : parsed.protocol === 'https:'
      ? 443
      : 80;
  if (!config.security.allowedPorts.includes(port)) {
    throw forbidden(`Port ${port} is not allowed for public URL inspection`);
  }
}

function assertPublicHostname(hostname) {
  const host = String(hostname || '').toLowerCase().replace(/\.$/, '');
  if (!host) throw invalidUrl('The URL must include a hostname');
  if (host === 'localhost' || host.endsWith('.localhost')) throw forbidden();
  if (host.endsWith('.local') || host.endsWith('.internal') || host.endsWith('.home.arpa')) {
    throw forbidden();
  }
  if (net.isIP(host) && isPrivateIp(host)) throw forbidden();
  return host;
}

function validatePublicUrl(value) {
  const parsed = parseUrl(value);
  assertPublicHostname(parsed.hostname);
  assertAllowedPort(parsed);
  return parsed;
}

function normalizeDomain(value) {
  const domain = String(value || '').trim().toLowerCase().replace(/\.$/, '');
  if (!domain) throw badRequest('The domain query parameter is required');
  if (domain.length > 253) throw badRequest('The domain is too long');
  if (net.isIP(domain)) throw badRequest('Enter a domain name, not an IP address');
  if (!/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain)) {
    throw badRequest('The domain name is not valid');
  }
  assertPublicHostname(domain);
  return domain;
}

function parseYouTubeId(value) {
  const parsed = parseUrl(value);
  const host = parsed.hostname.replace(/^www\./, '').replace(/^m\./, '');
  let id = '';
  if (host === 'youtu.be') {
    id = parsed.pathname.split('/').filter(Boolean)[0] || '';
  } else if (host === 'youtube.com' || host === 'music.youtube.com' || host === 'youtube-nocookie.com') {
    if (parsed.pathname === '/watch') id = parsed.searchParams.get('v') || '';
    else {
      const match = parsed.pathname.match(/^\/(?:shorts|live|embed|v)\/([A-Za-z0-9_-]{11})/);
      if (match) id = match[1];
    }
  }
  if (!/^[A-Za-z0-9_-]{11}$/.test(id)) throw invalidUrl('The URL does not contain a valid YouTube video id');
  return id;
}

function parseTweetId(value) {
  const parsed = parseUrl(value);
  const match = parsed.pathname.match(/\/status(?:es)?\/(\d+)/);
  if (!match) throw invalidUrl('The URL does not contain a valid X/Twitter status id');
  return match[1];
}

function parseRedditId(value) {
  const parsed = parseUrl(value);
  const match = parsed.pathname.match(/\/comments\/([a-z0-9]+)/i);
  if (match) return match[1];
  const short = parsed.hostname === 'redd.it' ? parsed.pathname.split('/').filter(Boolean)[0] : '';
  if (/^[a-z0-9]+$/i.test(short)) return short;
  throw invalidUrl('The URL does not contain a valid Reddit post id');
}

function parsePinterestId(value) {
  const parsed = parseUrl(value);
  const match = parsed.pathname.match(/\/pin\/(\d+)/);
  if (!match) throw invalidUrl('The URL does not contain a valid Pinterest pin id');
  return match[1];
}

function platformFromUrl(value) {
  const parsed = parseUrl(value);
  const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
  if (host === 'youtube.com' || host === 'youtu.be' || host === 'm.youtube.com' || host === 'music.youtube.com') return 'youtube';
  if (host.endsWith('tiktok.com')) return 'tiktok';
  if (host === 'instagram.com') return 'instagram';
  if (host.endsWith('facebook.com') || host === 'fb.watch') return 'facebook';
  if (host === 'x.com' || host === 'twitter.com') return 'twitter';
  if (host === 'reddit.com' || host === 'redd.it' || host.endsWith('.reddit.com')) return 'reddit';
  if (host === 'pinterest.com' || host.endsWith('.pinterest.com') || host === 'pin.it') return 'pinterest';
  if (host === 'threads.net' || host === 'threads.com') return 'threads';
  return null;
}

module.exports = {
  parseUrl,
  validatePublicUrl,
  assertPublicHostname,
  assertAllowedPort,
  isPrivateIp,
  normalizeDomain,
  parseYouTubeId,
  parseTweetId,
  parseRedditId,
  parsePinterestId,
  platformFromUrl,
};
