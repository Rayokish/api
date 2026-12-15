'use strict';

const crypto = require('crypto');
const config = require('../config');
const apiKeys = require('../services/apiKeyService');

const failures = new Map();
const WINDOW_MS = 60_000;
const MAX_ATTEMPTS = 60;
const PUBLIC_API_PATHS = new Set(['/api/ai/health']);
const CREATOR = config.creator;
const INTERNAL_PROBE_SECRET = crypto.randomBytes(32).toString('hex');

function fail(res, status, message) {
  return res.status(status).json({ status, success: false, creator: CREATOR, message });
}
function isBlocked(ip) {
  const now = Date.now();
  const entry = failures.get(ip);
  if (!entry || now - entry.started >= WINDOW_MS) return false;
  return entry.count >= MAX_ATTEMPTS;
}
function recordFailure(ip) {
  const now = Date.now();
  const entry = failures.get(ip);
  if (!entry || now - entry.started >= WINDOW_MS) failures.set(ip, { started: now, count: 1 });
  else entry.count += 1;
  if (failures.size > 10000) for (const [key, value] of failures) if (now - value.started >= WINDOW_MS) failures.delete(key);
  return isBlocked(ip);
}
function rejected(res, ip, status, message) {
  if (recordFailure(ip)) return fail(res, 429, 'Too many authentication attempts; try again later');
  return fail(res, status, message);
}
function extractKey(req) {
  const queryKey = req.query?.apikey;
  const headerKey = req.get('x-api-key');
  if (typeof queryKey === 'string' && queryKey) return queryKey;
  if (typeof headerKey === 'string' && headerKey) return headerKey;
  return null;
}
function isLoopback(req) {
  const address = req.socket?.remoteAddress || '';
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1';
}
function isInternalProbe(req) {
  const supplied = Buffer.from(req.get('x-kish-internal-probe') || '');
  const expected = Buffer.from(INTERNAL_PROBE_SECRET);
  return isLoopback(req) && supplied.length === expected.length && crypto.timingSafeEqual(supplied, expected);
}

module.exports = async function apiKeyAuth(req, res, next) {
  const pathname = new URL(req.originalUrl, 'http://localhost').pathname;
  if (PUBLIC_API_PATHS.has(pathname)) return next();
  if (isInternalProbe(req)) return next();
  const ip = req.ip || req.socket?.remoteAddress || 'unknown';
  if (isBlocked(ip)) return fail(res, 429, 'Too many authentication attempts; try again later');
  const key = extractKey(req);
  if (!key) return rejected(res, ip, 401, 'API key is required');

  try {
    const reservation = await apiKeys.reserve(key);
    if (reservation.error === 'unknown') return rejected(res, ip, 401, 'Unregistered API Key Detected!');
    if (reservation.error === 'disabled') return rejected(res, ip, 403, 'API key is disabled');
    if (reservation.error === 'expired') return rejected(res, ip, 403, 'API key has expired');
    if (reservation.error === 'quota') return fail(res, 429, 'Daily API request limit exceeded');

    req.apiAccount = reservation.account;
    req.apiKey = key;
    let finalized = false;
    res.once('finish', () => {
      if (!finalized && res.statusCode >= 400) {
        finalized = true;
        apiKeys.refund(key, reservation.token).catch(error => console.error('API usage rollback failed:', error.message));
      } else finalized = true;
    });
    res.once('close', () => {
      if (!finalized && !res.writableFinished) {
        finalized = true;
        apiKeys.refund(key, reservation.token).catch(error => console.error('API usage rollback failed:', error.message));
      }
    });
    return next();
  } catch (error) {
    console.error('API-key authorization failed:', error.message);
    return fail(res, 503, 'Authentication service temporarily unavailable');
  }
};

module.exports.extractKey = extractKey;
module.exports.INTERNAL_PROBE_SECRET = INTERNAL_PROBE_SECRET;
module.exports.isInternalProbe = isInternalProbe;
