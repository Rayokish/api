'use strict';

const config = require('../config');
const { endpoints, categories } = require('./catalog');
const { registries, allRegistries } = require('../providers');
const stats = require('./stats');
const logger = require('../utils/logger');

let lastHealthRun = null;
let checking = false;
let timer = null;
const statusMap = { online: 'ONLINE', degraded: 'DEGRADED', offline: 'OFFLINE', unknown: 'UNKNOWN' };

async function checkAll() {
  if (checking) return;
  checking = true;
  const started = Date.now();
  try {
    await Promise.all(allRegistries().map((registry) => registry.checkHealth()));
    lastHealthRun = new Date().toISOString();
  } finally {
    checking = false;
    logger.info('Provider health check completed', { latencyMs: Date.now() - started });
  }
}

function providersSnapshot() {
  return allRegistries().map((registry) => registry.getHealth());
}

function endpointStatus(endpoint) {
  if (!endpoint.provider) return { status: 'ONLINE', reason: 'Local implementation; no upstream provider required' };
  const registry = endpoint.provider.startsWith('ephoto:')
    ? require('../providers').getRegistry(endpoint.provider)
    : registries[endpoint.provider];
  if (!registry || !registry.size) return { status: 'REQUIRES CREDENTIALS', reason: 'No provider is configured' };
  const health = registry.getHealth();
  const status = statusMap[health.status] || 'UNKNOWN';
  const unavailableProvider = health.providers.every((provider) => provider.health === 'offline');
  const allUnknown = health.providers.every((provider) => provider.health === 'unknown');
  return {
    status: unavailableProvider ? 'OFFLINE' : allUnknown ? 'UNKNOWN' : status,
    provider_status: status,
    provider: health.platform,
    reason: unavailableProvider ? 'All configured providers failed their latest health check' : null,
  };
}

function snapshot() {
  const providers = providersSnapshot();
  const catalog = endpoints.map((entry) => ({ ...entry, ...endpointStatus(entry) }));
  const online = catalog.filter((entry) => entry.status === 'ONLINE').length;
  const failed = catalog.filter((entry) => ['OFFLINE', 'BROKEN'].includes(entry.status)).length;
  const healthStatuses = providers.flatMap((group) => group.providers.map((provider) => provider.health));
  const hasOffline = healthStatuses.some((status) => status === 'offline');
  const hasOnline = healthStatuses.some((status) => status === 'online');
  const overall = hasOffline ? 'DEGRADED' : hasOnline ? 'ONLINE' : 'UNKNOWN';
  return {
    status: overall,
    server: { status: 'ONLINE', uptime_seconds: Math.round(process.uptime()), ...stats.snapshot() },
    endpoint_count: catalog.length,
    online_endpoints: online,
    failed_endpoints: failed,
    categories,
    endpoints: catalog,
    providers,
    last_check: lastHealthRun,
    checking,
  };
}

function start() {
  if (!config.health.enabled || timer) return;
  timer = setTimeout(() => {
    checkAll().catch((error) => logger.error('Health check failed', { message: error.message }));
    timer = setInterval(() => checkAll().catch((error) => logger.error('Health check failed', { message: error.message })), config.health.intervalMs);
    timer.unref?.();
  }, config.health.startupDelayMs);
  timer.unref?.();
}

function stop() {
  if (timer) clearTimeout(timer);
  timer = null;
}

module.exports = { checkAll, snapshot, start, stop };
