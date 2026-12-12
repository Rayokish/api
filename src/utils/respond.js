'use strict';

const config = require('../config');

function success(res, result, status = 200, meta) {
  if (status && typeof status === 'object') {
    meta = status;
    status = 200;
  }
  const body = { success: true, status, creator: config.app.creator, result };
  if (meta) body.meta = meta;
  return res.status(status).json(body);
}

function binary(res, buffer, { contentType, filename, cacheControl = 'no-store' }) {
  res.status(200);
  res.setHeader('Content-Type', contentType);
  res.setHeader('Content-Length', buffer.length);
  res.setHeader('Cache-Control', cacheControl);
  if (filename) res.setHeader('Content-Disposition', `inline; filename="${String(filename).replace(/["\\]/g, '')}"`);
  return res.end(buffer);
}

function absoluteBase(req) {
  if (config.app.publicBaseUrl) return config.app.publicBaseUrl;
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  const proto = forwardedProto || req.protocol || 'http';
  return `${proto}://${req.get('host')}`;
}

function asyncHandler(handler) {
  return function wrappedAsyncHandler(req, res, next) {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}

module.exports = { success, binary, absoluteBase, asyncHandler };
