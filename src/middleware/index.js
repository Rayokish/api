'use strict';

const crypto = require('crypto');
const config = require('../config');
const logger = require('../utils/logger');
const stats = require('../monitoring/stats');
const { normalizeError } = require('../utils/errors');

function requestLogger(req, res, next) {
  req.id = crypto.randomUUID();
  res.setHeader('X-Request-Id', req.id);
  const started = Date.now();
  res.on('finish', () => {
    const latencyMs = Date.now() - started;
    stats.increment(res.statusCode);
    logger.info('HTTP request', {
      requestId: req.id,
      method: req.method,
      path: req.originalUrl?.split('?')[0],
      status: res.statusCode,
      latencyMs,
      ip: req.ip,
    });
  });
  next();
}

function apiKey(req, res, next) {
  if (!config.security.apiKey) return next();
  const supplied = req.get('x-api-key') || req.query.api_key;
  const a = Buffer.from(String(supplied || ''));
  const b = Buffer.from(config.security.apiKey);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return res.status(401).json({ success: false, status: 401, creator: config.app.creator, error: { code: 'UNAUTHORIZED', message: 'A valid API key is required' } });
  }
  return next();
}

function notFound(req, res) {
  res.status(404).json({ success: false, status: 404, creator: config.app.creator, error: { code: 'NOT_FOUND', message: 'Route not found' } });
}

function errorHandler(error, req, res, next) {
  if (res.headersSent) return next(error);
  const normalized = normalizeError(error);
  logger.error('Request failed', {
    requestId: req.id,
    code: normalized.code,
    message: error?.message,
    stack: config.app.isProduction ? undefined : error?.stack,
  });
  const body = {
    success: false,
    status: normalized.status,
    creator: config.app.creator,
    error: {
      code: normalized.code,
      message: normalized.expose || normalized.status < 500
        ? normalized.message
        : 'An unexpected internal error occurred',
      ...(normalized.details && normalized.status < 500 ? { details: normalized.details } : {}),
      request_id: req.id,
    },
  };
  return res.status(normalized.status).json(body);
}

module.exports = { requestLogger, apiKey, notFound, errorHandler };
