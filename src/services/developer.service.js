'use strict';

const dns = require('dns').promises;
const tls = require('tls');
const os = require('os');
const net = require('net');
const cheerio = require('cheerio');
const config = require('../config');
const { safeRequest, safeText } = require('../utils/ssrf');
const { validatePublicUrl, normalizeDomain, isPrivateIp } = require('../utils/url');
const { badRequest, upstream, timeout } = require('../utils/errors');

function normalizeIp(value) {
  return String(value || '').replace(/^::ffff:/, '').trim();
}

async function ipLookup(value) {
  const ip = normalizeIp(value);
  if (!net.isIP(ip)) throw badRequest('Provide a valid IPv4 or IPv6 address');
  if (isPrivateIp(ip)) {
    return {
      ip,
      private: true,
      message: 'Private and reserved addresses are not sent to third-party lookup services',
    };
  }
  const response = await safeRequest(`https://ipwho.is/${encodeURIComponent(ip)}`, {
    timeoutMs: 10_000,
    maxBytes: 256 * 1024,
  });
  let data;
  try {
    data = JSON.parse(Buffer.isBuffer(response.data) ? response.data.toString('utf8') : response.data);
  } catch {
    throw upstream('The IP lookup service returned invalid JSON');
  }
  if (data.success === false) throw badRequest(data.message || 'The IP lookup failed');
  return data;
}

async function dnsLookup(domainValue, typeValue = 'A') {
  const domain = normalizeDomain(domainValue);
  const type = String(typeValue || 'A').toUpperCase();
  const allowed = ['A', 'AAAA', 'MX', 'TXT', 'NS', 'CNAME', 'SOA', 'CAA'];
  if (!allowed.includes(type)) throw badRequest(`type must be one of: ${allowed.join(', ')}`);
  const started = Date.now();
  const result = await Promise.race([
    dns.resolve(domain, type),
    new Promise((_, reject) => setTimeout(() => reject(timeout('DNS lookup timed out')), 8_000)),
  ]);
  return {
    domain,
    type,
    records: result,
    count: Array.isArray(result) ? result.length : 1,
    latency_ms: Date.now() - started,
    resolver: dns.getServers(),
  };
}

function filterHeaders(headers = {}) {
  const out = {};
  for (const [key, value] of Object.entries(headers)) {
    if (['set-cookie', 'cookie', 'authorization'].includes(key.toLowerCase())) continue;
    out[key] = Array.isArray(value) ? value.join(', ') : String(value).slice(0, 1000);
  }
  return out;
}

async function httpInspect(urlValue, methodValue = 'GET') {
  const method = String(methodValue || 'GET').toUpperCase();
  if (!['GET', 'HEAD'].includes(method)) throw badRequest('method must be GET or HEAD');
  const url = validatePublicUrl(urlValue);
  const started = Date.now();
  const response = await safeRequest(url.toString(), {
    method,
    timeoutMs: 15_000,
    maxBytes: 1024 * 1024,
    headers: { Accept: '*/*' },
  });
  const elapsed = Date.now() - started;
  const contentType = String(response.headers['content-type'] || '');
  let preview = null;
  if (method === 'GET' && response.data) {
    const buffer = Buffer.isBuffer(response.data) ? response.data : Buffer.from(String(response.data));
    if (/text|json|xml|javascript/i.test(contentType)) {
      preview = buffer.toString('utf8', 0, Math.min(buffer.length, 2000));
    }
  }
  return {
    url: url.toString(),
    final_url: response.url,
    method,
    status: response.status,
    ok: response.status >= 200 && response.status < 400,
    latency_ms: elapsed,
    redirects: response.redirects,
    content_type: contentType || null,
    content_length: Number(response.headers['content-length']) || null,
    headers: filterHeaders(response.headers),
    body_preview: preview,
  };
}

async function siteMetadata(urlValue) {
  const url = validatePublicUrl(urlValue);
  const response = await safeText(url.toString(), {
    timeoutMs: 15_000,
    maxBytes: 2 * 1024 * 1024,
    headers: { Accept: 'text/html,application/xhtml+xml' },
  });
  if (response.status >= 400) throw badRequest(`The site returned HTTP ${response.status}`);
  const $ = cheerio.load(response.text);
  const meta = (name) =>
    $(`meta[property="${name}"]`).attr('content') ||
    $(`meta[name="${name}"]`).attr('content') ||
    null;
  const faviconHref = $('link[rel~="icon"]').first().attr('href');
  let favicon = null;
  if (faviconHref) {
    try {
      favicon = new URL(faviconHref, response.url).toString();
    } catch {
      favicon = null;
    }
  }
  return {
    url: url.toString(),
    final_url: response.url,
    title: $('title').first().text().trim() || meta('og:title'),
    description: meta('description') || meta('og:description'),
    canonical: $('link[rel="canonical"]').attr('href') || null,
    favicon,
    og: {
      title: meta('og:title'),
      description: meta('og:description'),
      image: meta('og:image'),
      type: meta('og:type'),
      site_name: meta('og:site_name'),
    },
    twitter: {
      card: meta('twitter:card'),
      title: meta('twitter:title'),
      image: meta('twitter:image'),
    },
    language: $('html').attr('lang') || null,
  };
}

function userAgent(value) {
  const ua = String(value || '').trim();
  if (!ua) throw badRequest('The ua query parameter is required');
  if (ua.length > 1024) throw badRequest('The user agent is too long');
  const browser =
    /Edg\/([\d.]+)/.exec(ua)?.[0] ||
    /OPR\/([\d.]+)/.exec(ua)?.[0] ||
    /Chrome\/([\d.]+)/.exec(ua)?.[0] ||
    /Firefox\/([\d.]+)/.exec(ua)?.[0] ||
    /Version\/([\d.]+).*Safari/.exec(ua)?.[0] ||
    null;
  const osMatch =
    /Windows NT ([\d.]+)/.exec(ua)?.[0] ||
    /Android ([\d.]+)/.exec(ua)?.[0] ||
    /(iPhone|iPad).*OS ([\d_]+)/.exec(ua)?.[0] ||
    /Mac OS X ([\d_]+)/.exec(ua)?.[0] ||
    /Linux/.exec(ua)?.[0] ||
    null;
  return {
    user_agent: ua,
    browser: browser || 'Unknown',
    operating_system: osMatch || 'Unknown',
    device: /Mobile|Android|iPhone/.test(ua) ? 'mobile' : /iPad|Tablet/.test(ua) ? 'tablet' : 'desktop',
    bot: /bot|crawler|spider|headless/i.test(ua),
  };
}

async function sslInfo(hostValue) {
  const host = normalizeDomain(hostValue);
  const started = Date.now();
  const certificate = await new Promise((resolve, reject) => {
    const socket = tls.connect(
      { host, port: 443, servername: host, rejectUnauthorized: false, timeout: 8_000 },
      () => {
        const cert = socket.getPeerCertificate();
        const protocol = socket.getProtocol();
        const cipher = socket.getCipher();
        socket.end();
        if (!cert || !cert.valid_to) return reject(upstream('The host did not present a certificate'));
        return resolve({
          subject: cert.subject,
          issuer: cert.issuer,
          valid_from: cert.valid_from,
          valid_to: cert.valid_to,
          days_remaining: Math.floor((new Date(cert.valid_to).getTime() - Date.now()) / 86_400_000),
          serial_number: cert.serialNumber,
          fingerprint256: cert.fingerprint256,
          protocol,
          cipher: cipher?.name || null,
        });
      }
    );
    socket.on('timeout', () => {
      socket.destroy();
      reject(timeout('The TLS handshake timed out'));
    });
    socket.on('error', (error) => reject(upstream(`TLS connection failed: ${error.message}`)));
  });
  return { host, port: 443, latency_ms: Date.now() - started, certificate };
}

function serverInfo() {
  return {
    name: config.app.name,
    version: config.app.version,
    environment: config.app.env,
    node: process.version,
    platform: process.platform,
    architecture: process.arch,
    pid: process.pid,
    uptime_seconds: Math.round(process.uptime()),
    memory: {
      rss_mb: Math.round(process.memoryUsage().rss / 1024 / 1024),
      heap_used_mb: Math.round(process.memoryUsage().heapUsed / 1024 / 1024),
      heap_total_mb: Math.round(process.memoryUsage().heapTotal / 1024 / 1024),
    },
    os: {
      type: os.type(),
      release: os.release(),
      cpus: os.cpus().length,
      total_memory_mb: Math.round(os.totalmem() / 1024 / 1024),
      free_memory_mb: Math.round(os.freemem() / 1024 / 1024),
    },
  };
}

module.exports = { ipLookup, dnsLookup, httpInspect, siteMetadata, userAgent, sslInfo, serverInfo };
