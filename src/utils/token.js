'use strict';

const crypto = require('crypto');
const config = require('../config');
const { forbidden } = require('./errors');

function base64url(input) {
  return Buffer.from(input).toString('base64url');
}

function sign(payload) {
  return crypto
    .createHmac('sha256', config.token.secret)
    .update(payload)
    .digest('base64url');
}

function createDownloadToken(data) {
  const payload = {
    ...data,
    exp: Date.now() + config.token.ttlMs,
  };
  const encoded = base64url(JSON.stringify(payload));
  return `${encoded}.${sign(encoded)}`;
}

function verifyDownloadToken(token) {
  if (typeof token !== 'string' || !token.includes('.')) {
    throw forbidden('The download token is invalid');
  }
  const [encoded, signature] = token.split('.');
  const expected = sign(encoded);
  const a = Buffer.from(signature || '');
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    throw forbidden('The download token is invalid');
  }
  let payload;
  try {
    payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
  } catch {
    throw forbidden('The download token is invalid');
  }
  if (!payload.exp || payload.exp < Date.now()) {
    throw forbidden('The download token has expired');
  }
  return payload;
}

module.exports = { createDownloadToken, verifyDownloadToken };
