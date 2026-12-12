'use strict';

const express = require('express');
const { asyncHandler } = require('../utils/respond');
const { success, absoluteBase } = require('../utils/respond');
const download = require('../services/download.service');
const { badRequest } = require('../utils/errors');
const { validatePublicUrl } = require('../utils/url');

const router = express.Router();
function urlParam(req) {
  const value = req.query.url || req.query.link;
  if (!value) throw badRequest('The url query parameter is required');
  return validatePublicUrl(value).toString();
}
function handler(fn) {
  return asyncHandler(async (req, res) => success(res, await fn(urlParam(req)), { requestId: req.id }));
}

router.get('/ytmp3', asyncHandler(async (req, res) => success(res, await download.youtube(urlParam(req), 'mp3', absoluteBase(req)))));
router.get('/ytmp4', asyncHandler(async (req, res) => success(res, await download.youtube(urlParam(req), 'mp4', absoluteBase(req)))));
router.get('/tiktok', handler(download.tiktok));
router.get('/instagram', handler(download.instagram));
router.get('/facebook', handler(download.facebook));
router.get('/twitter', handler(download.twitter));
router.get('/reddit', handler(download.reddit));
router.get('/pinterest', handler(download.pinterest));
router.get('/threads', handler(download.threads));

router.get('/stream/audio/:token', asyncHandler(async (req, res) => download.streamAudio(req, res, req.params.token)));
router.get('/stream/video/:token', asyncHandler(async (req, res) => download.streamVideo(req, res, req.params.token)));

module.exports = router;
