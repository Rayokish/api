'use strict';

const http = require('http');
const https = require('https');
const dns = require('dns');
const axios = require('axios');
const config = require('../config');
const { validatePublicUrl, isPrivateIp } = require('./url');
const { forbidden, badRequest, upstream, timeout, appError } = require('./errors');

function publicLookup(hostname, options, callback) {
  dns.lookup(hostname, { all: true, family: options?.family || 0 }, (error, addresses) => {
    if (error) return callback(error);
    const blocked = addresses.find((address) => isPrivateIp(address.address));
    if (blocked) return callback(forbidden('The hostname resolves to a private address'));
    if (!addresses.length) return callback(new Error('The hostname did not resolve'));
    return callback(null, addresses[0].address, addresses[0].family);
  });
}

const httpAgent = new http.Agent({ lookup: publicLookup, keepAlive: true, maxSockets: 50 });
const httpsAgent = new https.Agent({ lookup: publicLookup, keepAlive: true, maxSockets: 50 });

const BASE_HEADERS = {
  'User-Agent': 'GHOST-API/2.0 (+https://api.kishtech.co.ke)',
  Accept: '*/*',
};

function sanitizeHeaders(headers = {}) {
  const out = {};
  const blocked = new Set([
    'host',
    'connection',
    'content-length',
    'transfer-encoding',
    'upgrade',
    'proxy-authorization',
    'proxy-connection',
    'te',
    'trailer',
  ]);
  for (const [key, value] of Object.entries(headers)) {
    const lower = key.toLowerCase();
    if (blocked.has(lower)) continue;
    if (typeof value !== 'string' && typeof value !== 'number') continue;
    out[key] = String(value).slice(0, 1024);
  }
  return out;
}

async function safeRequest(inputUrl, options = {}) {
  const {
    method = 'GET',
    headers = {},
    body,
    timeoutMs = 15_000,
    maxBytes = config.security.maxRemoteBytes,
    maxRedirects = config.security.maxRedirects,
    responseType = 'arraybuffer',
    validateBody = true,
  } = options;

  let current = validatePublicUrl(inputUrl);
  let redirects = 0;

  while (true) {
    let response;
    try {
      response = await axios.request({
        url: current.toString(),
        method,
        headers: { ...BASE_HEADERS, ...sanitizeHeaders(headers) },
        data: body,
        timeout: timeoutMs,
        maxRedirects: 0,
        maxContentLength: maxBytes,
        maxBodyLength: maxBytes,
        responseType,
        httpAgent,
        httpsAgent,
        validateStatus: () => true,
        decompress: true,
      });
    } catch (error) {
      if (error?.code === 'ECONNABORTED' || error?.code === 'ETIMEDOUT') {
        throw timeout('The remote host timed out');
      }
      if (error?.message?.includes('maxContentLength')) {
        throw appError('PAYLOAD_TOO_LARGE', 'The remote response is too large');
      }
      throw upstream('The remote host could not be reached');
    }

    const status = response.status;
    if (status >= 300 && status < 400 && response.headers.location) {
      if (redirects >= maxRedirects) throw badRequest('Too many redirects');
      redirects += 1;
      let next;
      try {
        next = new URL(response.headers.location, current);
      } catch {
        throw badRequest('The remote host returned an invalid redirect');
      }
      current = validatePublicUrl(next.toString());
      continue;
    }

    if (validateBody && response.data && Buffer.isBuffer(response.data) && response.data.length > maxBytes) {
      throw appError('PAYLOAD_TOO_LARGE', 'The remote response is too large');
    }

    return {
      status,
      headers: response.headers,
      data: response.data,
      url: current.toString(),
      redirects,
    };
  }
}

async function safeText(inputUrl, options = {}) {
  const response = await safeRequest(inputUrl, { ...options, responseType: 'text' });
  const text = typeof response.data === 'string' ? response.data : String(response.data || '');
  return { ...response, text };
}

async function safeJson(inputUrl, options = {}) {
  const response = await safeText(inputUrl, options);
  try {
    return { ...response, json: JSON.parse(response.text) };
  } catch {
    throw upstream('The remote host did not return valid JSON');
  }
}

module.exports = { safeRequest, safeText, safeJson, publicLookup, httpAgent, httpsAgent };
