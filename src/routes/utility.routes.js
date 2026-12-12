'use strict';

const express = require('express');
const text = require('../services/text.service');
const creative = require('../services/creative.service');
const { success, asyncHandler } = require('../utils/respond');
const { badRequest } = require('../utils/errors');
const router = express.Router();
const value = (req) => req.query.text ?? req.query.value ?? '';

router.get('/text/base64', (req, res) => success(res, text.base64(value(req), req.query.action || 'encode')));
router.get('/text/url', (req, res) => success(res, text.urlCodec(value(req), req.query.action || 'encode')));
router.get('/text/json', (req, res) => success(res, text.json(value(req), req.query.action || 'format', req.query.spaces)));
router.get('/text/case', (req, res) => success(res, { type: req.query.type || 'lower', output: text.changeCase(value(req), req.query.type || 'lower') }));
router.get('/text/count', (req, res) => success(res, text.count(value(req))));
router.get('/text/hash', (req, res) => success(res, text.hash(value(req), req.query.algorithm || 'sha256')));
router.get('/text/uuid', (req, res) => success(res, text.uuid(req.query.count)));
router.get('/text/password-strength', (req, res) => success(res, text.passwordStrength(req.query.password || '')));

router.get('/creative/qr', asyncHandler(async (req, res) => {
  const content = req.query.text || req.query.url;
  if (!content) throw badRequest('The text or url parameter is required');
  const result = await creative.qr(content, { size: req.query.size, format: req.query.format, dark: req.query.dark, light: req.query.light });
  if (Buffer.isBuffer(result)) return res.type(req.query.format === 'svg' ? 'image/svg+xml' : 'image/png').send(result);
  if (result?.buffer) return res.type(result.contentType || 'image/png').send(result.buffer);
  return success(res, result);
}));
router.get('/creative/palette', (req, res) => success(res, creative.palette(req.query.color, req.query.count)));
router.get('/creative/color', (req, res) => success(res, creative.colorInfo(req.query.color || '')));
router.get('/creative/gradient-text', (req, res) => success(res, creative.gradientText(value(req), req.query)));
router.get('/creative/stylish-text', (req, res) => success(res, { styles: creative.stylish(value(req), req.query.style) }));
router.get('/creative/emoji', (req, res) => success(res, creative.emoji(req.query.q || req.query.query || '')));

module.exports = router;
