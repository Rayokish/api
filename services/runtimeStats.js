'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');

const DATA_FILE = path.resolve(process.env.STATUS_FILE || path.join(__dirname, '../routes/status.json'));
const FLUSH_INTERVAL_MS = Math.max(5000, Number(process.env.STATUS_FLUSH_INTERVAL_MS) || 30000);
const WARNING_THRESHOLD = Math.min(99, Math.max(1, Number(process.env.MEMORY_WARNING_PERCENT) || 80));
const CRITICAL_THRESHOLD = Math.min(100, Math.max(WARNING_THRESHOLD, Number(process.env.MEMORY_CRITICAL_PERCENT) || 90));
const startedAt = Date.now();
let persisted = { serverStartTime: startedAt, lastUpdated: startedAt, totalRequests: 0, runtimeSeconds: 0 };
let requestsSinceStart = 0;
let lastPersistedAt = startedAt;
let initPromise;
let writeQueue = Promise.resolve();
let interval;
let memoryLogInterval;
let lastMemoryLevel = 'normal';

function formatBytes(bytes) {
  if (!Number.isFinite(bytes)) return 'unknown';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit++; }
  return `${value.toFixed(2)} ${units[unit]}`;
}

async function readCgroupMemory() {
  const candidates = [
    ['/sys/fs/cgroup/memory.current', '/sys/fs/cgroup/memory.max'],
    ['/sys/fs/cgroup/memory/memory.usage_in_bytes', '/sys/fs/cgroup/memory/memory.limit_in_bytes']
  ];
  for (const [usagePath, limitPath] of candidates) {
    try {
      const [usageText, limitText] = await Promise.all([
        fs.promises.readFile(usagePath, 'utf8'), fs.promises.readFile(limitPath, 'utf8')
      ]);
      const usage = Number(usageText.trim());
      const limit = limitText.trim() === 'max' ? Infinity : Number(limitText.trim());
      if (Number.isFinite(usage) && Number.isFinite(limit) && limit > 0 && limit < 2 ** 60) {
        return { usage, limit, percent: Math.min(100, usage / limit * 100) };
      }
    } catch {}
  }
  return null;
}

async function getMemorySnapshot() {
  const memory = process.memoryUsage();
  const container = await readCgroupMemory();
  return {
    rss: memory.rss,
    heapUsed: memory.heapUsed,
    heapTotal: memory.heapTotal,
    external: memory.external,
    arrayBuffers: memory.arrayBuffers,
    container: container ? {
      usedBytes: container.usage, limitBytes: container.limit,
      used: formatBytes(container.usage), limit: formatBytes(container.limit), percent: Number(container.percent.toFixed(1))
    } : null,
    warningThresholdPercent: WARNING_THRESHOLD,
    criticalThresholdPercent: CRITICAL_THRESHOLD
  };
}

function initialize() {
  if (!initPromise) {
    initPromise = (async () => {
      try {
        const parsed = JSON.parse(await fs.promises.readFile(DATA_FILE, 'utf8'));
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          persisted = {
            ...parsed,
            serverStartTime: Number(parsed.serverStartTime) || startedAt,
            lastUpdated: Number(parsed.lastUpdated) || startedAt,
            totalRequests: Math.max(0, Number(parsed.totalRequests) || 0),
            runtimeSeconds: Math.max(0, Number(parsed.runtimeSeconds) || 0)
          };
        }
      } catch (error) {
        if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) {
          console.error('[RuntimeStats] Could not load persisted stats:', error.message);
        }
      }
      lastPersistedAt = Date.now();
      return persisted;
    })();
  }
  return initPromise;
}

function increment() { requestsSinceStart += 1; }

function formatRuntime(seconds) {
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  return [d && `${d}d`, h && `${h}h`, m && `${m}m`, s && `${s}s`].filter(Boolean).join(' ') || '0s';
}

async function snapshot() {
  await initialize();
  const now = Date.now();
  const runtimeSeconds = persisted.runtimeSeconds + Math.max(0, Math.floor((now - lastPersistedAt) / 1000));
  const memory = await getMemorySnapshot();
  const free = os.freemem();
  const total = os.totalmem();
  return {
    ...persisted,
    lastUpdated: now,
    totalRequests: persisted.totalRequests + requestsSinceStart,
    runtimeSeconds,
    runtime: formatRuntime(runtimeSeconds),
    memoryUsage: {
      free: formatBytes(free), total: formatBytes(total),
      rss: formatBytes(memory.rss), heapUsed: formatBytes(memory.heapUsed),
      heapTotal: formatBytes(memory.heapTotal), external: formatBytes(memory.external),
      arrayBuffers: formatBytes(memory.arrayBuffers), container: memory.container
    },
    processMemory: memory
  };
}

async function atomicWrite(data) {
  await fs.promises.mkdir(path.dirname(DATA_FILE), { recursive: true });
  const temp = `${DATA_FILE}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`;
  try {
    await fs.promises.writeFile(temp, `${JSON.stringify(data, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
    await fs.promises.rename(temp, DATA_FILE);
  } finally {
    await fs.promises.rm(temp, { force: true }).catch(() => {});
  }
}

async function withFileLock(operation) {
  const lockDir = `${DATA_FILE}.lock`;
  const deadline = Date.now() + 15000;
  while (true) {
    try {
      await fs.promises.mkdir(lockDir, { mode: 0o700 });
      break;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      try {
        const stat = await fs.promises.stat(lockDir);
        if (Date.now() - stat.mtimeMs > 60000) {
          await fs.promises.rm(lockDir, { recursive: true, force: true });
          continue;
        }
      } catch (statError) {
        if (statError.code === 'ENOENT') continue;
      }
      if (Date.now() >= deadline) throw new Error('Timed out waiting for the status statistics lock');
      await new Promise(resolve => setTimeout(resolve, 20 + Math.floor(Math.random() * 40)));
    }
  }
  try { return await operation(); }
  finally { await fs.promises.rm(lockDir, { recursive: true, force: true }).catch(() => {}); }
}

function flush() {
  const operation = writeQueue.then(async () => {
    await initialize();
    const capturedRequests = requestsSinceStart;
    const data = await snapshot();
    delete data.processMemory;
    const toPersist = await withFileLock(async () => {
      let latest = { ...persisted };
      try {
        const value = JSON.parse(await fs.promises.readFile(DATA_FILE, 'utf8'));
        if (value && typeof value === 'object' && !Array.isArray(value)) latest = { ...latest, ...value };
      } catch (error) {
        if (error.code !== 'ENOENT') throw new Error(`Unable to safely merge status statistics: ${error.message}`);
      }
      const now = Date.now();
      const elapsed = Math.max(0, Math.floor((now - (Number(latest.lastUpdated) || now)) / 1000));
      const runtimeSeconds = (Number(latest.runtimeSeconds) || 0) + elapsed;
      const merged = {
        ...latest, ...data,
        serverStartTime: Number(latest.serverStartTime) || startedAt,
        totalRequests: (Number(latest.totalRequests) || 0) + capturedRequests,
        runtimeSeconds,
        runtime: formatRuntime(runtimeSeconds),
        lastUpdated: now
      };
      await atomicWrite(merged);
      return merged;
    });
    persisted = toPersist;
    requestsSinceStart = Math.max(0, requestsSinceStart - capturedRequests);
    lastPersistedAt = Date.now();
  });
  writeQueue = operation.catch(error => console.error('[RuntimeStats] Persist failed:', error.message));
  return operation;
}

function start() {
  if (interval) return;
  initialize().then(() => flush()).catch(error => console.error('[RuntimeStats] Initialize failed:', error.message));
  interval = setInterval(() => { flush().catch(() => {}); }, FLUSH_INTERVAL_MS);
  interval.unref?.();
  memoryLogInterval = setInterval(async () => {
    try {
      const memory = await getMemorySnapshot();
      const percent = memory.container?.percent;
      const level = percent == null ? 'normal' : percent >= CRITICAL_THRESHOLD ? 'critical' : percent >= WARNING_THRESHOLD ? 'warning' : 'normal';
      const line = {
        rss: memory.rss, heapUsed: memory.heapUsed, heapTotal: memory.heapTotal,
        external: memory.external, arrayBuffers: memory.arrayBuffers,
        container: memory.container, level
      };
      if (level !== lastMemoryLevel || level !== 'normal') console[level === 'critical' ? 'error' : level === 'warning' ? 'warn' : 'log']('[Memory]', JSON.stringify(line));
      else console.log('[Memory]', JSON.stringify(line));
      lastMemoryLevel = level;
    } catch (error) { console.warn('[Memory] Monitoring failed:', error.message); }
  }, 30000);
  memoryLogInterval.unref?.();
}

async function stop() {
  if (interval) clearInterval(interval);
  if (memoryLogInterval) clearInterval(memoryLogInterval);
  interval = memoryLogInterval = null;
  await flush();
}

module.exports = { DATA_FILE, initialize, increment, snapshot, flush, start, stop, getMemorySnapshot, readCgroupMemory, formatBytes, formatRuntime };
