const express = require('express');
const router = express.Router();
const os = require('os');
const fs = require('fs');
const path = require('path');
const statusMonitor = require('../middleware/statusMonitor');
const apiKeyService = require('../services/apiKeyService');
const config = require('../config');
const startTime = Date.now();

const UPDATE_INTERVAL = 1000;
const DATA_FILE = path.join(__dirname, './status.json');

function formatBytes(bytes) {
  const byteToKB = 1 / 1024;
  const byteToMB = 1 / Math.pow(1024, 2);
  const byteToGB = 1 / Math.pow(1024, 3);

  if (bytes >= Math.pow(1024, 3)) {
    return (bytes * byteToGB).toFixed(2) + ' GB';
  } else if (bytes >= Math.pow(1024, 2)) {
    return (bytes * byteToMB).toFixed(2) + ' MB';
  } else if (bytes >= 1024) {
    return (bytes * byteToKB).toFixed(2) + ' KB';
  }
  return bytes.toFixed(2) + ' bytes';
}

function runtime(seconds) {
  seconds = Number(seconds);
  const d = Math.floor(seconds / (3600 * 24));
  const h = Math.floor((seconds % (3600 * 24)) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  const parts = [];
  if (d > 0) parts.push(d + 'd');
  if (h > 0) parts.push(h + 'h');
  if (m > 0) parts.push(m + 'm');
  if (s > 0) parts.push(s + 's');
  return parts.join(' ') || '0s';
}

function initializeDataFile() {
  try {
    if (!fs.existsSync(path.dirname(DATA_FILE))) {
      fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
    }
    const defaults = {
      serverStartTime: startTime,
      lastUpdated: Date.now(),
      totalRequests: 0,
      memoryUsage: {
        free: formatBytes(os.freemem()),
        total: formatBytes(os.totalmem())
      },
      runtimeSeconds: 0,
      runtime: '0s'
    };
    if (!fs.existsSync(DATA_FILE)) {
      fs.writeFileSync(DATA_FILE, JSON.stringify(defaults, null, 2));
      return defaults;
    }
  } catch (err) {
    console.error('Error initializing data file:', err);
  }
}

function readStatsFile() {
  try {
    if (fs.existsSync(DATA_FILE)) {
      const data = fs.readFileSync(DATA_FILE, 'utf8');
      return JSON.parse(data);
    }
    return null;
  } catch (err) {
    console.error('Error reading stats file:', err);
    return null;
  }
}

function updateStatsFile() {
  try {
    let currentStats = readStatsFile();
    if (!currentStats) return;

    const now = Date.now();
    const elapsed = Math.floor((now - currentStats.lastUpdated) / 1000);
    currentStats.runtimeSeconds = (currentStats.runtimeSeconds || 0) + elapsed;
    currentStats.runtime = runtime(currentStats.runtimeSeconds);
    currentStats.lastUpdated = now;
    currentStats.memoryUsage = {
      free: formatBytes(os.freemem()),
      total: formatBytes(os.totalmem())
    };

    const tempFile = DATA_FILE + '.tmp';
    fs.writeFileSync(tempFile, JSON.stringify(currentStats, null, 2));
    fs.renameSync(tempFile, DATA_FILE);
  } catch (err) {
    console.error('Error updating stats file:', err);
  }
}

initializeDataFile();
const statsInterval = setInterval(updateStatsFile, UPDATE_INTERVAL);
if (typeof statsInterval.unref === 'function') statsInterval.unref();
updateStatsFile();

router.get('/runtime', (req, res) => {
  const stats = readStatsFile() || {};
  res.json({ runtime: stats.runtime || '0s' });
});

// ✅ Main /status route (Nested)
router.get('/status', (req, res) => {
  const stats = readStatsFile() || {};
  const health = statusMonitor.getStatus();

  const freeBytes = os.freemem();
  const totalBytes = os.totalmem();
  const usedBytes = totalBytes - freeBytes;

  res.json({
    server: {
      runtime: stats.runtime || '0s',
      memory: `${formatBytes(usedBytes)} used / ${formatBytes(totalBytes)} total`,
      totalRequests: stats.totalRequests || 0,
      lastUpdated: stats.lastUpdated ? new Date(stats.lastUpdated).toISOString() : 'Never',
      uptime: runtime(process.uptime())
    },
    api: {
      status: health.overall,
      lastCheck: health.lastCheck,
      endpoints: health.endpoints
    }
  });
});

// ✅ Hidden route for dashboard badges
router.get('/endpoint-status', (req, res) => {
  const health = statusMonitor.getStatus();
  res.json({
    overall: health.overall,
    lastCheck: health.lastCheck,
    endpoints: health.endpoints
  });
});

router.get('/health', (req, res) => {
  const health = statusMonitor.getStatus();
  if (health.overall === 'active') {
    res.status(200).json({ status: 'OK' });
  } else if (health.overall === 'degraded') {
    res.status(207).json({ status: 'DEGRADED' });
  } else {
    res.status(503).json({ status: 'DOWN' });
  }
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

module.exports = router;
