'use strict';

const startedAt = Date.now();
let totalRequests = 0;
let totalErrors = 0;

function increment(statusCode) {
  totalRequests += 1;
  if (statusCode >= 500) totalErrors += 1;
}

function runtime(secondsValue) {
  const seconds = Number(secondsValue);
  const days = Math.floor(seconds / 86_400);
  const hours = Math.floor((seconds % 86_400) / 3_600);
  const minutes = Math.floor((seconds % 3_600) / 60);
  const secs = Math.floor(seconds % 60);
  const parts = [];
  if (days) parts.push(`${days}d`);
  if (hours) parts.push(`${hours}h`);
  if (minutes) parts.push(`${minutes}m`);
  if (secs) parts.push(`${secs}s`);
  return parts.join(' ') || '0s';
}

function snapshot() {
  const uptime = Math.round(process.uptime());
  const memory = process.memoryUsage();
  return {
    startedAt: new Date(startedAt).toISOString(),
    totalRequests,
    totalErrors,
    uptimeSeconds: uptime,
    uptime: runtime(uptime),
    memory: {
      rss_mb: Math.round(memory.rss / 1024 / 1024),
      heap_used_mb: Math.round(memory.heapUsed / 1024 / 1024),
      heap_total_mb: Math.round(memory.heapTotal / 1024 / 1024),
      external_mb: Math.round(memory.external / 1024 / 1024),
    },
  };
}

module.exports = { increment, snapshot, runtime };
