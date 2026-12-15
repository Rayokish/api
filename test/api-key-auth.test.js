'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs/promises');
const { execFileSync, spawn } = require('node:child_process');

const testData = path.join(os.tmpdir(), `kish-api-test-${process.pid}-${Date.now()}`);
process.env.DATA_DIR = testData;
process.env.STATUS_FILE = path.join(testData, 'status.json');
process.env.ADMIN_SECRET = 'test-admin-secret-only';
process.env.FREE_DAILY_LIMIT = '1500';
process.env.PREMIUM_DAILY_LIMIT = 'unlimited';
const service = require('../services/apiKeyService');
const runtimeStats = require('../services/runtimeStats');
const { StatusMonitor } = require('../middleware/statusMonitor');
const app = require('../server');
const apiKeyAuth = require('../middleware/apiKeyAuth');
let server;
let base;
const accounts = {};

before(async () => {
  await fs.mkdir(testData, { recursive: true });
  server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  accounts.free = await service.create({ username: 'Free Test', plan: 'Free', limit: 3 });
  accounts.premium = await service.create({ username: 'Premium Test', plan: 'Premium', limit: 10 });
  accounts.disabled = await service.create({ username: 'Disabled Test', plan: 'Free', limit: 5 });
  accounts.expired = await service.create({ username: 'Expired Test', plan: 'Free', limit: 5, expiryDate: '2000-01-01T00:00:00Z' });
  const all = JSON.parse(await fs.readFile(service.DATA_FILE, 'utf8'));
  const disabled = Object.values(all).find(x => x.username === 'Disabled Test');
  disabled.status = 'Disabled';
  await fs.writeFile(service.DATA_FILE, JSON.stringify(all, null, 2));
});

after(async () => {
  require('../middleware/statusMonitor').stop();
  await require('../services/runtimeStats').stop();
  if (server) await new Promise(resolve => server.close(resolve));
  await fs.rm(testData, { recursive: true, force: true });
});

async function request(url, options) {
  const response = await fetch(`${base}${url}`, options);
  const body = await response.json();
  return { status: response.status, body };
}
const apiUrl = '/api/ephoto/text-effects';

test('kish is registered as a 1,500/day Free key and reaches every API group', async () => {
  const account = await service.lookup('kish');
  assert.equal(account.username, 'Kish');
  assert.equal(account.plan, 'Free');
  assert.equal(account.limit, 1500);
  assert.equal((await request(`${apiUrl}?apikey=kish`)).status, 200);
  assert.equal((await request('/api/download/ytmp3?apikey=kish')).status, 400);
  assert.equal((await request('/api/ai/gpt?apikey=kish')).status, 400);
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal((await service.lookup('kish')).used, 1);
});

test('missing and arbitrary keys are rejected; gifted is not implicitly trusted', async () => {
  assert.equal((await request(apiUrl)).status, 401);
  assert.equal((await request(`${apiUrl}?apikey=not-registered`)).status, 401);
  const gifted = await request(`${apiUrl}?apikey=gifted`);
  assert.equal(gifted.status, 401);
  assert.equal(gifted.body.message, 'Unregistered API Key Detected!');
});

test('unknown API paths do not disclose the API-key query value', async () => {
  const marker = await service.create({ username: '404 Test', limit: 2 });
  const result = await request(`/api/not-a-real-route?apikey=${encodeURIComponent(marker.apikey)}`);
  assert.equal(result.status, 404);
  assert.equal(JSON.stringify(result.body).includes(marker.apikey), false);
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal((await service.lookup(marker.apikey)).used, 0);
});

test('all discovered API route groups require authentication and docs stay public', async () => {
  const paths = [
    '/api/download/ytmp3', '/api/download/ytmp4', '/api/download/tiktok',
    '/api/download/instagram', '/api/download/facebook', '/api/download/twitter',
    '/api/ephoto/text-effect/comic-3d', '/api/ephoto/text-effect/dragon-ball',
    '/api/ephoto/text-effect/silver-3d', '/api/ephoto/text-effect/colorful-neon',
    '/api/ephoto/text-effects',
    '/api/ai/gpt', '/api/ai/gpt2', '/api/ai/gpt4', '/api/ai/vision', '/api/ai/darkgo',
    '/api/tools/imageupscaler'
  ];
  for (const path of paths) assert.equal((await request(path)).status, 401, `${path} must require a key`);
  assert.ok((await fetch(`${base}/docs`)).status < 400);
  for (const path of ['/', '/status', '/runtime', '/endpoint-status']) {
    assert.ok((await fetch(`${base}${path}`)).status < 400, `${path} must remain public`);
  }
});

test('admin operations require the separate secret and listing never returns full keys', async () => {
  assert.equal((await request('/admin/keys')).status, 401);
  const list = await request('/admin/keys', { headers: { 'X-Admin-Secret': process.env.ADMIN_SECRET } });
  assert.equal(list.status, 200);
  assert.ok(list.body.result.every(item => !Object.hasOwn(item, 'apikey')));
});

test('admin can create, inspect, update, reset, disable, enable, and delete accounts', async () => {
  const headers = { 'X-Admin-Secret': process.env.ADMIN_SECRET, 'Content-Type': 'application/json' };
  const created = await request('/admin/keys', { method: 'POST', headers, body: JSON.stringify({ username: 'Managed Test', plan: 'Free', limit: 7 }) });
  assert.equal(created.status, 201);
  const { id, apikey } = created.body.result;
  assert.match(apikey, /^kish_[A-Za-z0-9_-]{40,}$/);
  const stat = await request(`/admin/keys/${id}/stats`, { headers });
  assert.equal(stat.body.result.limit, 7);
  assert.equal((await request(`/api/ephoto/text-effects?apikey=${apikey}`)).status, 200);
  const updated = await request(`/admin/keys/${id}`, { method: 'PATCH', headers, body: JSON.stringify({ plan: 'Premium', limit: 20, status: 'Disabled', resetUsage: true }) });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.result.used, 0);
  assert.equal((await request(`/api/ephoto/text-effects?apikey=${apikey}`)).status, 403);
  assert.equal((await request(`/admin/keys/${id}`, { method: 'PATCH', headers, body: JSON.stringify({ status: 'Active' }) })).status, 200);
  assert.equal((await request(`/admin/keys/${id}`, { method: 'DELETE', headers })).status, 200);
  assert.equal((await request(`/api/ephoto/text-effects?apikey=${apikey}`)).status, 401);
});

test('valid key works through X-API-Key and usage/account values are real', async () => {
  const result = await request(apiUrl, { headers: { 'X-API-Key': accounts.free.apikey } });
  assert.equal(result.status, 200);
  const info = await request(`/checkapikey?apikey=${encodeURIComponent(accounts.free.apikey)}`);
  assert.equal(info.status, 200);
  assert.equal(info.body.result.username, 'Free Test');
  assert.equal(info.body.result.plan, 'Free');
  assert.equal(info.body.result.used, 1);
  assert.equal(info.body.result.remainingLimit, 2);
});

test('premium keys work and quota failures do not consume usage', async () => {
  const result = await request(`${apiUrl}?apikey=${encodeURIComponent(accounts.premium.apikey)}`);
  assert.equal(result.status, 200);
  assert.equal((await service.lookup(accounts.premium.apikey)).plan, 'Premium');
  const invalidInput = await request(`/api/download/ytmp3?apikey=${encodeURIComponent(accounts.premium.apikey)}`);
  assert.equal(invalidInput.status, 400);
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal((await service.lookup(accounts.premium.apikey)).used, 1);
});

test('default Premium keys remain unlimited beyond 1,500 reservations', async () => {
  const premium = await service.create({ username: 'Unlimited Premium Test', plan: 'Premium' });
  assert.equal(premium.limit, 'Unlimited');
  const reservations = await Promise.all(Array.from({ length: 1501 }, () => service.reserve(premium.apikey)));
  assert.ok(reservations.every(result => result.account && !result.error));
  assert.equal(reservations.at(-1).account.used, 1501);
  assert.equal(reservations.at(-1).account.remainingLimit, 'Unlimited');
});

test('disabled, expired, and exhausted keys receive the correct statuses', async () => {
  assert.equal((await request(`${apiUrl}?apikey=${encodeURIComponent(accounts.disabled.apikey)}`)).status, 403);
  assert.equal((await request(`${apiUrl}?apikey=${encodeURIComponent(accounts.expired.apikey)}`)).status, 403);
  const exhausted = await service.create({ username: 'Exhausted Test', limit: 1 });
  assert.equal((await request(`${apiUrl}?apikey=${encodeURIComponent(exhausted.apikey)}`)).status, 200);
  assert.equal((await request(`${apiUrl}?apikey=${encodeURIComponent(exhausted.apikey)}`)).status, 429);
});

test('quota reservations stay within the account limit for concurrent requests', async () => {
  const responses = await Promise.all(Array.from({ length: 8 }, () => request(`${apiUrl}?apikey=${encodeURIComponent(accounts.free.apikey)}`)));
  assert.equal(responses.filter(x => x.status === 200).length, 2);
  assert.equal(responses.filter(x => x.status === 429).length, 6);
  const info = await service.lookup(accounts.free.apikey);
  assert.equal(info.used, 3);
  assert.equal(info.remainingLimit, 0);
});

test('public health endpoint remains callable without a user API key', async () => {
  const result = await request('/api/ai/health');
  assert.notEqual(result.status, 401);
});

test('private loopback status probes do not consume customer quota', async () => {
  const account = await service.create({ username: 'Probe Test', limit: 5 });
  const result = await request(apiUrl, { headers: { 'X-Kish-Internal-Probe': apiKeyAuth.INTERNAL_PROBE_SECRET } });
  assert.equal(result.status, 200);
  assert.equal((await service.lookup(account.apikey)).used, 0);
});

test('internal probe headers cannot bypass auth without loopback and the secret', async () => {
  for (const remoteAddress of ['127.0.0.1', '203.0.113.9']) {
    let nextCalled = false;
    const headers = remoteAddress === '203.0.113.9'
      ? { 'x-kish-internal-probe': apiKeyAuth.INTERNAL_PROBE_SECRET }
      : {};
    const req = {
      originalUrl: '/api/ephoto/text-effects', query: {}, ip: remoteAddress,
      socket: { remoteAddress }, get(name) { return headers[name.toLowerCase()]; }
    };
    const res = {
      statusCode: 200,
      status(code) { this.statusCode = code; return this; },
      json(body) { this.body = body; return this; }
    };
    await apiKeyAuth(req, res, () => { nextCalled = true; });
    assert.equal(nextCalled, false);
    assert.equal(res.statusCode, 401);
  }
});

test('public live and ready probes report process and local readiness without an API key', async () => {
  const live = await request('/health/live');
  assert.equal(live.status, 200);
  assert.equal(live.body.status, 'ACTIVE');
  const ready = await request('/health/ready');
  assert.equal(ready.status, 200);
  assert.equal(ready.body.status, 'ACTIVE');
  assert.equal(ready.body.ready, true);
});

test('status contract retains dashboard fields and reports exact health states', async () => {
  const statusMonitor = require('../middleware/statusMonitor');
  await statusMonitor.checkAllEndpoints();
  const registeredRoutes = statusMonitor.collectRoutes(app);
  const monitoredPaths = new Set([...statusMonitor.endpoints.values()].map(endpoint => endpoint.path));
  const unmonitoredApiRoutes = [...registeredRoutes].filter(route => route.startsWith('/api/') && !monitoredPaths.has(route));
  assert.deepEqual(unmonitoredApiRoutes, [], 'Every API route should have an operational health entry');
  for (const endpoint of statusMonitor.endpoints.values()) {
    assert.ok(registeredRoutes.has(endpoint.path), `Expected monitored route ${endpoint.path} to be registered`);
    if (!endpoint.lastObservedAt) assert.equal(endpoint.responseTime, null, 'Passive checks must not report a synthetic endpoint response time');
    else assert.ok(Number.isFinite(endpoint.responseTime), 'Observed endpoint timings must be numeric');
    assert.ok(Number.isFinite(endpoint.checkDurationMs));
  }
  const status = await request('/status');
  const statusHeaders = await fetch(`${base}/status`, { cache: 'no-store' });
  assert.match(statusHeaders.headers.get('cache-control'), /no-store/);
  const endpointStatusHeaders = await fetch(`${base}/endpoint-status`, { cache: 'no-store' });
  assert.match(endpointStatusHeaders.headers.get('cache-control'), /no-store/);
  assert.equal(status.status, 200);
  assert.ok('runtime' in status.body.server);
  assert.ok('totalRequests' in status.body.server);
  assert.ok('memory' in status.body.server);
  for (const field of ['rss', 'heapUsed', 'heapTotal', 'external', 'arrayBuffers']) {
    assert.ok(Number.isFinite(status.body.server.memoryDetails[field]), `memoryDetails.${field}`);
  }
  assert.ok(['ACTIVE', 'PARTIAL', 'DEGRADED', 'OFFLINE'].includes(status.body.api.status));
  for (const endpoint of Object.values(status.body.api.endpoints)) {
    assert.ok(['ACTIVE', 'OFFLINE'].includes(endpoint.status));
  }
  assert.equal(status.body.api.endpointSummary.active + status.body.api.endpointSummary.offline, status.body.api.endpointSummary.total);
});

test('passive status monitor checks route registration without executing handlers or providers', async () => {
  const express = require('express');
  const mockApp = express();
  let calls = 0;
  mockApp.get('/api/mock-expensive', (req, res) => { calls++; res.json({ ok: true }); });
  mockApp.get('/api/mock-local', (req, res) => { calls++; res.json({ ok: true }); });
  mockApp.locals.initialized = true;
  const monitor = new StatusMonitor();
  monitor.setApp(mockApp);
  monitor.registerEndpoint('mock', '/api/mock-expensive');
  monitor.registerEndpoint('local', '/api/mock-local', { local: true });
  await monitor.checkAllEndpoints();
  assert.equal(calls, 0);
  assert.equal(monitor.getStatus().overall, 'PARTIAL');
  assert.equal(monitor.getStatus().endpoints.mock.registered, true);
  assert.equal(monitor.getStatus().endpoints.mock.status, 'OFFLINE');
  assert.equal(monitor.getStatus().endpoints.local.status, 'ACTIVE');
  assert.deepEqual(monitor.getStatus().endpointSummary, { total: 2, active: 1, offline: 1 });
  assert.equal((await fetch(`${base}/api/mock-expensive`)).status, 401);
});

test('monitor reports DEGRADED when all endpoints are offline', async () => {
  const express = require('express');
  const mockApp = express();
  mockApp.get('/api/mock-offline', (req, res) => res.json({ ok: true }));
  mockApp.locals.initialized = true;
  const monitor = new StatusMonitor();
  monitor.setApp(mockApp);
  monitor.registerEndpoint('offline', '/api/mock-offline');
  await monitor.checkAllEndpoints();
  assert.equal(monitor.getStatus().endpoints.offline.status, 'OFFLINE');
  assert.equal(monitor.getStatus().overall, 'DEGRADED');
});

test('a successful observed Dragon Ball response marks the endpoint Active without a probe call', async () => {
  const express = require('express');
  const mockApp = express();
  mockApp.get('/api/ephoto/text-effect/dragon-ball', (req, res) => res.json({ ok: true }));
  mockApp.locals.initialized = true;
  const monitor = new StatusMonitor();
  monitor.setApp(mockApp);
  monitor.registerEndpoint('Dragon Ball', '/api/ephoto/text-effect/dragon-ball');
  await monitor.checkAllEndpoints();
  assert.equal(monitor.getStatus().endpoints['Dragon Ball'].status, 'OFFLINE');

  const observer = require('../middleware/healthObserver').createHealthObserver(monitor);
  const req = { originalUrl: '/api/ephoto/text-effect/dragon-ball?text=KISH' };
  const res = {
    statusCode: 200,
    json(body) { this.body = body; return this; }
  };
  observer(req, res, () => {});
  res.json({
    status: 200,
    success: true,
    creator: 'Kish',
    result: {
      effect: 'Dragon Ball Style',
      text: 'KISH',
      image_url: 'https://en.ephoto360.com/uploads/worigin/2023/06/30/create-dragon-ball-style-text-effects-online-_c9c4b.jpg'
    }
  });

  await monitor.checkAllEndpoints();
  assert.equal(monitor.getStatus().endpoints['Dragon Ball'].status, 'ACTIVE');
  assert.ok(Number.isFinite(Number(monitor.getStatus().endpoints['Dragon Ball'].responseTime.replace('ms', ''))));

  res.statusCode = 400;
  res.json({ status: 400, success: false, result: { error: 'text parameter is required' } });
  assert.equal(monitor.getStatus().endpoints['Dragon Ball'].status, 'ACTIVE', 'Invalid user input must not mark the provider offline');

  res.statusCode = 500;
  res.json({ status: 500, success: false, result: { error: 'provider failure' } });
  assert.equal(monitor.getStatus().endpoints['Dragon Ball'].status, 'OFFLINE');
  assert.equal(monitor.getStatus().overall, 'DEGRADED');
});

test('runtime metrics expose Node and container/process memory measurements', async () => {
  const nodeCheck = await require('../services/runtimeHealth').checkRuntime('node');
  assert.equal(nodeCheck.status, 'ACTIVE');
  assert.match(nodeCheck.version, /^v\d+/);
  const memory = await runtimeStats.getMemorySnapshot();
  for (const field of ['rss', 'heapUsed', 'heapTotal', 'external', 'arrayBuffers']) assert.ok(Number.isFinite(memory[field]));
});

test('uploaded files are copied from temp storage without buffering and temp files are removed', async () => {
  const uploadFile = require('../scrapers/tools/upload').uploadFile;
  const tempFile = path.join(testData, 'upload-temp');
  const contents = Buffer.from('bounded upload test payload');
  await fs.writeFile(tempFile, contents);
  const result = await uploadFile(tempFile, '../../unsafe name.txt', 'text/plain');
  const savedFile = path.join(__dirname, '../public/uploads', result.filename);
  try {
    assert.equal(result.size, contents.length);
    assert.match(result.filename, /^\d+-[a-f0-9]+-unsafe_name\.txt$/);
    assert.deepEqual(await fs.readFile(savedFile), contents);
    await assert.rejects(fs.access(tempFile));
  } finally {
    await fs.rm(savedFile, { force: true });
  }
});

test('spoofed axios user-agent is counted while authenticated loopback probe traffic is skipped', async () => {
  const beforeSpoof = (await runtimeStats.snapshot()).totalRequests;
  const spoofed = await fetch(`${base}/counter-probe-test`, { headers: { 'User-Agent': 'axios-compatible-client' } });
  assert.equal(spoofed.status, 404);
  const afterSpoof = (await runtimeStats.snapshot()).totalRequests;
  assert.equal(afterSpoof, beforeSpoof + 1);

  const beforeProbe = afterSpoof;
  const probe = await fetch(`${base}/api/internal-monitor-probe`, {
    headers: { 'X-Kish-Internal-Probe': apiKeyAuth.INTERNAL_PROBE_SECRET }
  });
  assert.equal(probe.status, 404);
  assert.equal((await runtimeStats.snapshot()).totalRequests, beforeProbe);
});

test('separate processes merge periodic request counts without losing increments', async () => {
  const sharedFile = path.join(testData, 'shared-counter.json');
  const script = "const s=require('./services/runtimeStats');for(let i=0;i<25;i++)s.increment();s.flush().catch(e=>{console.error(e);process.exitCode=1})";
  const runWorker = () => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['-e', script], {
      cwd: path.join(__dirname, '..'),
      env: { ...process.env, STATUS_FILE: sharedFile }
    });
    let stderr = '';
    child.stderr.on('data', chunk => { stderr += chunk; });
    child.once('error', reject);
    child.once('close', code => code === 0 ? resolve() : reject(new Error(stderr || `counter child exited ${code}`)));
  });
  await Promise.all([runWorker(), runWorker(), runWorker(), runWorker()]);
  const result = JSON.parse(await fs.readFile(sharedFile, 'utf8'));
  assert.equal(result.totalRequests, 100);
});

test('UTC daily reset is applied before quota decisions', async () => {
  const resetKey = await service.create({ username: 'Reset Test', limit: 1 });
  await service.reserve(resetKey.apikey);
  const db = JSON.parse(await fs.readFile(service.DATA_FILE, 'utf8'));
  const account = Object.values(db).find(x => x.username === 'Reset Test');
  account.usageDate = '2000-01-01';
  await fs.writeFile(service.DATA_FILE, JSON.stringify(db, null, 2));
  const reservation = await service.reserve(resetKey.apikey);
  assert.ok(reservation.account);
  assert.equal(reservation.account.used, 1);
});

test('key and usage data remain after reopening the persistent JSON database', async () => {
  const script = "require('./services/apiKeyService').lookup(process.argv[1]).then(x=>console.log(JSON.stringify({username:x.username,used:x.used})))";
  const data = execFileSync(process.execPath, ['-e', script, accounts.premium.apikey], {
    cwd: path.join(__dirname, '..'),
    env: { ...process.env, DATA_DIR: testData },
    encoding: 'utf8'
  });
  assert.deepEqual(JSON.parse(data.trim()), { username: 'Premium Test', used: 1 });
});
