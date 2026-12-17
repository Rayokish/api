'use strict';

const { execFile } = require('child_process');
const { promisify } = require('util');
const path = require('path');

const execFileAsync = promisify(execFile);
const CACHE_TTL_MS = Math.max(30000, Number(process.env.RUNTIME_CHECK_CACHE_MS) || 300000);
const TIMEOUT_MS = Math.max(500, Number(process.env.RUNTIME_CHECK_TIMEOUT_MS) || 2500);
const MAX_CONCURRENCY = Math.max(1, Math.min(8, Number(process.env.RUNTIME_CHECK_CONCURRENCY) || 4));
const cache = new Map();
const definitions = {
    node: { command: process.execPath, args: ['--version'] },
    python: { command: process.env.PYTHON_BIN || 'python3', args: ['--version'] },
    'yt-dlp': {
        command: process.env.YT_DLP_PYTHON || '/opt/venv/bin/python',
        args: ['-m', 'yt_dlp', '--version'],
        fallback: { command: process.env.PYTHON_BIN || 'python3', args: ['-m', 'yt_dlp', '--version'] }
    },
    deno: { command: process.env.DENO_BIN || 'deno', args: ['--version'] },
    ffmpeg: { command: process.env.FFMPEG_BIN || 'ffmpeg', args: ['-version'] }
};

async function runCheck(definition) {
    const { stdout, stderr } = await execFileAsync(definition.command, definition.args, {
        timeout: TIMEOUT_MS,
        maxBuffer: 128 * 1024,
        windowsHide: true,
        env: process.env
    });
    return String(stdout || stderr || '').trim().split('\n')[0].slice(0, 160);
}

function failureMessage(error, command) {
    if (error.code === 'ENOENT') return `${path.basename(command)} is not installed`;
    if (error.killed || error.code === 'ETIMEDOUT') return `Runtime version check timed out after ${TIMEOUT_MS}ms`;
    return error.message || 'Runtime check failed';
}

async function checkRuntime(name) {
    const cached = cache.get(name);
    if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) return cached.value;
    const startedAt = Date.now();
    const checkedAt = new Date();
    if (name === 'node') {
        const value = { status: 'ONLINE', version: process.version, checkedAt, responseTime: 0, error: null };
        cache.set(name, { timestamp: Date.now(), value });
        return value;
    }
    const definition = definitions[name];
    if (!definition) return { status: 'UNKNOWN', error: 'Runtime check is not defined', checkedAt, responseTime: Date.now() - startedAt };

    try {
        const version = await runCheck(definition);
        const value = version
            ? { status: 'ONLINE', version, checkedAt, responseTime: Date.now() - startedAt, error: null }
            : { status: 'OFFLINE', error: 'Runtime returned no version information', checkedAt, responseTime: Date.now() - startedAt };
        cache.set(name, { timestamp: Date.now(), value });
        return value;
    } catch (primaryError) {
        if (definition.fallback) {
            try {
                const version = await runCheck(definition.fallback);
                const value = version
                    ? { status: 'ONLINE', version, checkedAt, responseTime: Date.now() - startedAt, error: null, fallbackUsed: true }
                    : { status: 'OFFLINE', error: 'Fallback runtime returned no version', checkedAt, responseTime: Date.now() - startedAt };
                cache.set(name, { timestamp: Date.now(), value });
                return value;
            } catch (fallbackError) {
                const value = { status: 'OFFLINE', error: failureMessage(fallbackError, definition.fallback.command), checkedAt, responseTime: Date.now() - startedAt };
                cache.set(name, { timestamp: Date.now(), value });
                return value;
            }
        }
        const value = { status: 'OFFLINE', error: failureMessage(primaryError, definition.command), checkedAt, responseTime: Date.now() - startedAt };
        cache.set(name, { timestamp: Date.now(), value });
        return value;
    }
}

async function checkRuntimes(names = Object.keys(definitions)) {
    const uniqueNames = [...new Set(names)];
    const results = {};
    let cursor = 0;
    await Promise.all(Array.from({ length: Math.min(MAX_CONCURRENCY, uniqueNames.length) }, async () => {
        while (cursor < uniqueNames.length) {
            const name = uniqueNames[cursor++];
            results[name] = await checkRuntime(name);
        }
    }));
    return results;
}

function clearCache() { cache.clear(); }

module.exports = { checkRuntime, checkRuntimes, clearCache, definitions };
