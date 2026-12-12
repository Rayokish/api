'use strict';

const express = require('express');
const config = require('../config');
const health = require('../monitoring/health');
const { endpoints, categories } = require('../monitoring/catalog');
const stats = require('../monitoring/stats');
const { success } = require('../utils/respond');
const { getRegistry } = require('../providers');
const router = express.Router();

router.get('/health', (req, res) => res.status(200).json({ success: true, status: 'ONLINE', creator: config.app.creator, result: { status: 'ONLINE', timestamp: new Date().toISOString() } }));
router.get('/health/ready', (req, res) => {
  const ready = Boolean(config.app.port && process.uptime() > 0);
  return res.status(ready ? 200 : 503).json({ success: ready, status: ready ? 'ONLINE' : 'OFFLINE', creator: config.app.creator, result: { ready } });
});
router.get('/status', (req, res) => success(res, health.snapshot()));
router.get('/runtime', (req, res) => success(res, stats.snapshot()));
router.get('/api/catalog', (req, res) => success(res, { categories, endpoints: endpoints.map((endpoint) => ({ ...endpoint, status: health.snapshot().endpoints.find((item) => item.id === endpoint.id)?.status || 'UNKNOWN' })) }));
router.get('/api/providers', (req, res) => success(res, health.snapshot().providers));
router.get('/api/providers/:platform', (req, res) => {
  const registry = getRegistry(req.params.platform);
  if (!registry) return res.status(404).json({ success: false, status: 404, creator: config.app.creator, error: { code: 'NOT_FOUND', message: 'Provider group not found' } });
  return success(res, registry.getHealth());
});

module.exports = router;
