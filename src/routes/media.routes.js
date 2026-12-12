'use strict';

const express = require('express');
const { asyncHandler, success } = require('../utils/respond');
const media = require('../services/media.service');
const images = require('../services/image.service');
const ephoto = require('../services/ephoto.service');
const { badRequest } = require('../utils/errors');
const { validatePublicUrl } = require('../utils/url');

const router = express.Router();
const getUrl = (req) => {
  const value = req.query.url || req.query.link;
  if (!value) throw badRequest('The url query parameter is required');
  return validatePublicUrl(value).toString();
};
const sendBinary = (res, item) => res.status(200).set('Content-Type', item.contentType).set('Content-Length', String(item.buffer.length)).set('Cache-Control', 'private, max-age=300').send(item.buffer);

router.get('/media/validate', (req, res) => success(res, { valid: true, url: getUrl(req) }));
router.get('/media/info', asyncHandler(async (req, res) => success(res, await media.inspect(getUrl(req)))));
router.get('/media/metadata', asyncHandler(async (req, res) => success(res, await media.metadata(getUrl(req)))));
router.get('/media/thumbnail', asyncHandler(async (req, res) => sendBinary(res, await media.thumbnail(getUrl(req), req.query.size))));

router.get('/image/info', asyncHandler(async (req, res) => success(res, await images.info(getUrl(req)))));
router.get('/image/compress', asyncHandler(async (req, res) => sendBinary(res, await images.compress(getUrl(req), req.query.quality, req.query.format))));
router.get('/image/convert', asyncHandler(async (req, res) => sendBinary(res, await images.convert(getUrl(req), req.query.format || 'webp'))));
router.get('/image/resize', asyncHandler(async (req, res) => sendBinary(res, await images.resize(getUrl(req), req.query))));
router.get('/image/thumbnail', asyncHandler(async (req, res) => sendBinary(res, await images.thumbnail(getUrl(req), req.query.size))));

router.get('/ephoto/effects', (req, res) => success(res, ephoto.list()));
router.get('/ephoto/text-effects', (req, res) => success(res, { effects: ephoto.list() }));
router.get('/ephoto/text-effect/:effect', asyncHandler(async (req, res) => success(res, await ephoto.generate(req.params.effect, req.query.text))));

module.exports = router;
