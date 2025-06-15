const express = require('express');
const router = express.Router();
const os = require('os');
const fs = require('fs');
const path = require('path');
const startTime = Date.now();

const UPDATE_INTERVAL = 1000; // 1 second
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

setInterval(updateStatsFile, UPDATE_INTERVAL);
updateStatsFile();

router.get('/runtime', (req, res) => {
  const stats = readStatsFile() || {};
  res.json({
    runtime: stats.runtime || '0s'
  });
});

router.get('/status', (req, res) => {
  const stats = readStatsFile() || {};
  res.json({
    runtime: stats.runtime || '0s',
    memory: `${stats.memoryUsage?.free || '0'} / ${stats.memoryUsage?.total || '0'}`,
    totalRequests: stats.totalRequests || 0,
    lastUpdated: stats.lastUpdated ? new Date(stats.lastUpdated).toISOString() : 'Never'
  });
});

module.exports = router;
