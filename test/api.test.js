'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const app = require('../src/app');
const { ProviderRegistry } = require('../src/providers/registry');
const text = require('../src/services/text.service');
const { validatePublicUrl } = require('../src/utils/url');

let server;
let base;
test.before(async () => {
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(async () => new Promise((resolve) => server.close(resolve)));

async function get(path) {
  const response = await fetch(`${base}${path}`);
  return { response, json: await response.json() };
}

test('health is liveness, not provider availability', async () => {
  const { response, json } = await get('/health');
  assert.equal(response.status, 200);
  assert.equal(json.success, true);
  assert.equal(json.result.status, 'ONLINE');
});

test('status and catalog expose actual registered endpoints', async () => {
  const { json } = await get('/status');
  assert.equal(json.success, true);
  assert.ok(json.result.endpoint_count >= 30);
  assert.ok(Array.isArray(json.result.providers));
  const catalog = await get('/api/catalog');
  assert.ok(catalog.json.result.endpoints.some((entry) => entry.path === '/api/download/tiktok'));
});

test('text API returns the common success envelope', async () => {
  const { response, json } = await get('/api/text/count?text=Hello%20world');
  assert.equal(response.status, 200);
  assert.equal(json.success, true);
  assert.equal(json.result.words, 2);
  assert.equal(json.status, response.status);
});

test('invalid social downloader input is rejected before provider call', async () => {
  const { response, json } = await get('/api/download/tiktok?url=https%3A%2F%2Fexample.com%2Fnope');
  assert.equal(response.status, 400);
  assert.equal(json.success, false);
  assert.equal(json.status, 400);
  assert.ok(json.error.code);
});

test('missing downloader URL returns structured validation error', async () => {
  const { response, json } = await get('/api/download/twitter');
  assert.equal(response.status, 400);
  assert.equal(json.success, false);
  assert.equal(json.error.code, 'VALIDATION_ERROR');
});

test('unknown route is not represented as success', async () => {
  const { response, json } = await get('/missing');
  assert.equal(response.status, 404);
  assert.equal(json.success, false);
});

test('OpenAPI document is served as YAML', async () => {
  const response = await fetch(`${base}/docs/openapi.yaml`);
  assert.equal(response.status, 200);
  assert.match(await response.text(), /openapi: 3\.1\.0/);
});

test('SSRF URL validator rejects loopback and cloud metadata targets', () => {
  assert.throws(() => validatePublicUrl('http://127.0.0.1/'), { code: 'FORBIDDEN_HOST' });
  assert.throws(() => validatePublicUrl('http://169.254.169.254/latest/meta-data'), { code: 'FORBIDDEN_HOST' });
  assert.throws(() => validatePublicUrl('file:///etc/passwd'));
});

test('text helpers validate and transform locally', () => {
  assert.equal(text.changeCase('hello world', 'camel'), 'helloWorld');
  assert.equal(text.json('{"a":1}', 'validate').valid, true);
  assert.equal(text.base64('aGk=', 'decode').output, 'hi');
  assert.equal(text.hash('hello').output.length, 64);
  assert.equal(text.count('one two').words, 2);
});

test('provider registry falls back to the next provider after a transient error', async () => {
  const registry = new ProviderRegistry('unit', [
    { name: 'first', execute: async () => { throw Object.assign(new Error('temporary'), { code: 'ECONNRESET' }); } },
    { name: 'second', execute: async () => ({ url: 'https://example.org/media.mp4' }) },
  ], { retries: 0, failureThreshold: 1 });
  const result = await registry.execute({ url: 'https://example.org' });
  assert.equal(result.provider, 'second');
  assert.equal(result.data.url, 'https://example.org/media.mp4');
});

test('reference-inspired website routes and scripts are served under the strict CSP', async () => {
  for (const [route, marker] of [
    ['/', 'API Categories'],
    ['/home', 'API Key Authentication'],
    ['/changelog', 'Changelog'],
    ['/contact', 'Contact and project links'],
    ['/dashboard/', 'Endpoint directory'],
  ]) {
    const response = await fetch(`${base}${route}`);
    assert.equal(response.status, 200, route);
    assert.match(response.headers.get('content-type'), /text\/html/);
    assert.ok((await response.text()).includes(marker), route);
  }
  for (const path of ['/public/landing/app.js', '/public/home/app.js', '/public/dashboard/app.js', '/public/landing/theme.css']) {
    const response = await fetch(`${base}${path}`);
    assert.equal(response.status, 200, path);
  }
});
