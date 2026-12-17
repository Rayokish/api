'use strict';

const express = require('express');
const fs = require('fs');
const os = require('os');
const path = require('path');
const router = express.Router();
const statusMonitor = require('../middleware/statusMonitor');
const apiKeyService = require('../services/apiKeyService');
const runtimeStats = require('../services/runtimeStats');
const config = require('../config');
const startTime = Date.now();

function formatBytes(bytes) { return runtimeStats.formatBytes(bytes); }

async function readiness() {
  if (statusMonitor.app?.locals?.initialized !== true) return { ready: false, error: 'Application initialization is incomplete' };
  try {
    await Promise.all([
      fs.promises.access(path.dirname(apiKeyService.DATA_FILE), fs.constants.R_OK | fs.constants.W_OK),
      fs.promises.access(path.dirname(runtimeStats.DATA_FILE), fs.constants.R_OK | fs.constants.W_OK)
    ]);
    return { ready: true, error: null };
  } catch (error) {
    return { ready: false, error: `Required local storage is unavailable: ${error.message}` };
  }
}

router.get('/health/live', (req, res) => {
  res.status(200).json({ status: 'ONLINE', uptime: process.uptime() });
});

router.get('/health/ready', async (req, res) => {
  const result = await readiness();
  res.status(result.ready ? 200 : 503).json({ status: result.ready ? 'ONLINE' : 'OFFLINE', ready: result.ready, error: result.error });
});

router.get('/runtime', async (req, res) => {
  try {
    const stats = await runtimeStats.snapshot();
    res.json({ runtime: stats.runtime || runtimeStats.formatRuntime(process.uptime()) });
  } catch (error) {
    res.json({ runtime: runtimeStats.formatRuntime(process.uptime()), error: 'Persisted runtime statistics are temporarily unavailable' });
  }
});

router.get('/status', async (req, res) => {
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.set('Pragma', 'no-cache');
  res.set('Expires', '0');
  let stats;
  try { stats = await runtimeStats.snapshot(); }
  catch { stats = { totalRequests: 0, runtime: runtimeStats.formatRuntime(process.uptime()), lastUpdated: null }; }
  const memory = await runtimeStats.getMemorySnapshot();
  const health = statusMonitor.getStatus();
  const freeBytes = os.freemem();
  const totalBytes = os.totalmem();
  const usedBytes = totalBytes - freeBytes;

  res.json({
    server: {
      runtime: stats.runtime || runtimeStats.formatRuntime(process.uptime()),
      memory: `${formatBytes(usedBytes)} used / ${formatBytes(totalBytes)} total`,
      totalRequests: stats.totalRequests || 0,
      lastUpdated: stats.lastUpdated ? new Date(stats.lastUpdated).toISOString() : 'Never',
      uptime: runtimeStats.formatRuntime(process.uptime()),
      memoryDetails: memory
    },
    api: {
      status: health.overall,
      endpointSummary: health.endpointSummary,
      lastCheck: health.lastCheck,
      lastCheckDurationMs: health.lastCheckDurationMs,
      runtimes: health.runtimes,
      endpoints: health.endpoints
    }
  });
});

router.get('/endpoint-status', (req, res) => {
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.set('Pragma', 'no-cache');
  res.set('Expires', '0');
  const health = statusMonitor.getStatus();
  res.json({ overall: health.overall, endpointSummary: health.endpointSummary, lastCheck: health.lastCheck, runtimes: health.runtimes, endpoints: health.endpoints });
});

router.get('/health', async (req, res) => {
  const result = await readiness();
  if (result.ready) return res.status(200).json({ status: 'ONLINE', ready: true });
  return res.status(503).json({ status: 'OFFLINE', ready: false, error: result.error });
});

// Account lookup only returns data belonging to the supplied registered key.
router.get('/checkapikey', async (req, res) => {
  const apikey = typeof req.query.apikey === 'string' ? req.query.apikey : req.get('x-api-key');
  if (!apikey) return res.status(401).json({ status: 401, success: false, creator: config.creator, message: 'API key is required' });
  try {
    const result = await apiKeyService.lookup(apikey);
    if (!result) return res.status(401).json({ status: 401, success: false, creator: config.creator, message: 'Unregistered API Key Detected!' });
    return res.json({ status: 200, success: true, creator: config.creator, result });
  } catch (error) {
    console.error('Account lookup failed:', error.message);
    return res.status(503).json({ status: 503, success: false, creator: config.creator, message: 'Account service temporarily unavailable' });
  }
});

// Exposed for unit tests only.
router._readiness = readiness;
router._startTime = startTime;
module.exports = router;
