'use strict';

const { execFile } = require('child_process');
const { promisify } = require('util');
const path = require('path');
const execFileAsync = promisify(execFile);
const CACHE_TTL_MS = Math.max(30000, Number(process.env.RUNTIME_CHECK_CACHE_MS) || 300000);
const TIMEOUT_MS = Math.max(500, Number(process.env.RUNTIME_CHECK_TIMEOUT_MS) || 2500);
const cache = new Map();

const definitions = {
  node: { command: process.execPath, args: ['--version'] },
  python: { command: process.env.PYTHON_BIN || 'python3', args: ['--version'] },
  'yt-dlp': { command: process.env.YT_DLP_PATH || '/opt/venv/bin/yt-dlp', args: ['--version'] },
  deno: { command: process.env.DENO_BIN || 'deno', args: ['--version'] },
  ffmpeg: { command: process.env.FFMPEG_BIN || 'ffmpeg', args: ['-version'] }
};

async function checkRuntime(name) {
  if (name === 'node') return { status: 'ACTIVE', version: process.version, checkedAt: new Date().toISOString() };
  const definition = definitions[name];
  if (!definition) return { status: 'UNKNOWN', error: 'Runtime check is not defined', checkedAt: new Date().toISOString() };
  const cached = cache.get(name);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) return cached.value;
  const checkedAt = new Date().toISOString();
  try {
    const { stdout, stderr } = await execFileAsync(definition.command, definition.args, {
      timeout: TIMEOUT_MS,
      maxBuffer: 128 * 1024,
      windowsHide: true,
      env: process.env
    });
    const version = String(stdout || stderr).trim().split('\n')[0].slice(0, 160);
    const value = version
      ? { status: 'ACTIVE', version, checkedAt }
      : { status: 'DEGRADED', error: 'Runtime returned no version information', checkedAt };
    cache.set(name, { timestamp: Date.now(), value });
    return value;
  } catch (error) {
    const value = { status: 'DEGRADED', error: error.code === 'ENOENT' ? `${path.basename(definition.command)} is not installed` : (error.message || 'Runtime check failed'), checkedAt };
    cache.set(name, { timestamp: Date.now(), value });
    return value;
  }
}

async function checkRuntimes(names = Object.keys(definitions)) {
  const entries = await Promise.all(names.map(async name => [name, await checkRuntime(name)]));
  return Object.fromEntries(entries);
}

function clearCache() { cache.clear(); }
module.exports = { checkRuntime, checkRuntimes, clearCache, definitions };
