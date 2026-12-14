'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs/promises');
const { execFileSync } = require('node:child_process');

const testData = path.join(os.tmpdir(), `kish-api-test-${process.pid}-${Date.now()}`);
process.env.DATA_DIR = testData;
process.env.ADMIN_SECRET = 'test-admin-secret-only';
process.env.FREE_DAILY_LIMIT = '1500';
process.env.PREMIUM_DAILY_LIMIT = 'unlimited';
const service = require('../services/apiKeyService');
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
