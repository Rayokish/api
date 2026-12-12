'use strict';

const express = require('express');
const dev = require('../services/developer.service');
const { success, asyncHandler } = require('../utils/respond');
const { badRequest } = require('../utils/errors');
const { validatePublicUrl } = require('../utils/url');
const router = express.Router();
const required = (value, field) => { if (!value) throw badRequest(`The ${field} parameter is required`); return value; };
const url = (req) => validatePublicUrl(required(req.query.url, 'url')).toString();

router.get('/developer/ip', asyncHandler(async (req, res) => success(res, await dev.ipLookup(req.query.ip))));
router.get('/developer/dns', asyncHandler(async (req, res) => success(res, await dev.dnsLookup(required(req.query.domain, 'domain'), req.query.type || 'A'))));
router.get('/developer/http', asyncHandler(async (req, res) => success(res, await dev.httpInspect(url(req), req.query.method || 'GET'))));
router.get('/developer/url-status', asyncHandler(async (req, res) => {
  const result = await dev.httpInspect(url(req), 'HEAD');
  return success(res, { reachable: result.status >= 200 && result.status < 400, ...result });
}));
router.get('/developer/metadata', asyncHandler(async (req, res) => success(res, await dev.siteMetadata(url(req)))));
router.get('/developer/user-agent', (req, res) => success(res, dev.userAgent(req.query.ua || req.get('user-agent') || '')));
router.get('/developer/ssl', asyncHandler(async (req, res) => success(res, await dev.sslInfo(required(req.query.host, 'host')))));
router.get('/developer/server', (req, res) => success(res, dev.serverInfo()));
router.get('/developer/test', asyncHandler(async (req, res) => success(res, await dev.httpInspect(url(req), 'GET'))));

module.exports = router;
