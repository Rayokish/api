'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, '../database'));
const DATA_FILE = path.join(DATA_DIR, 'apikeys.json');
let queue = Promise.resolve();

function serialize(operation) {
  const result = queue.then(operation);
  queue = result.catch(() => {});
  return result;
}

function todayUTC() { return new Date().toISOString().slice(0, 10); }
function safeEqual(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}
function normalizeDatabase(parsed) {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Invalid API-key database format');
  return parsed;
}
async function ensureDatabase() {
  await fs.promises.mkdir(DATA_DIR, { recursive: true, mode: 0o700 });
  try {
    await fs.promises.access(DATA_FILE, fs.constants.F_OK);
  } catch {
    try { await atomicWrite({}); } catch (error) { if (error.code !== 'EEXIST') throw error; }
  }
}
async function readDatabase() {
  await ensureDatabase();
  try { return normalizeDatabase(JSON.parse(await fs.promises.readFile(DATA_FILE, 'utf8'))); }
  catch (error) {
    if (error instanceof SyntaxError) throw new Error(`API-key database is corrupted (${DATA_FILE}); refusing to overwrite it`);
    throw error;
  }
}
async function atomicWrite(data) {
  await fs.promises.mkdir(DATA_DIR, { recursive: true, mode: 0o700 });
  const tmp = path.join(DATA_DIR, `.apikeys-${process.pid}-${crypto.randomBytes(8).toString('hex')}.tmp`);
  const handle = await fs.promises.open(tmp, 'wx', 0o600);
  try { await handle.writeFile(`${JSON.stringify(data, null, 2)}\n`, 'utf8'); await handle.sync(); }
  finally { await handle.close(); }
  await fs.promises.rename(tmp, DATA_FILE);
  try { const dir = await fs.promises.open(DATA_DIR, 'r'); await dir.sync(); await dir.close(); } catch {}
}
function refreshDay(account) {
  const today = todayUTC();
  if (account.usageDate !== today) { account.usageDate = today; account.used = 0; }
}
function remaining(account) { return Math.max(0, Number(account.limit) - Number(account.used)); }
function publicAccount(account, includeKey = false) {
  const result = {
    username: account.username, plan: account.plan, status: account.status,
    limit: account.limit, used: account.used, remainingLimit: remaining(account),
    registeredDate: account.registeredDate, expiryDate: account.expiryDate || null,
    lastRequestDate: account.lastRequestDate || null,
    customMessage: account.customMessage || '', metadata: account.metadata || {}
  };
  if (includeKey) result.apikey = account.apikey;
  return result;
}
function validateAccount(account) {
  if (!account || !['Free', 'Premium'].includes(account.plan) || !['Active', 'Disabled'].includes(account.status)) throw new Error('Invalid API-key account record');
  if (!Number.isSafeInteger(account.limit) || account.limit < 1 || !Number.isSafeInteger(account.used) || account.used < 0) throw new Error('Invalid API-key quota');
}
function findKey(db, candidate) {
  if (typeof candidate !== 'string' || candidate.length < 1 || candidate.length > 512) return null;
  // Compare against every stored key of matching length, avoiding direct string equality.
  let match = null;
  for (const account of Object.values(db)) if (safeEqual(candidate, account.apikey)) match = account;
  return match;
}

async function lookup(candidate) {
  return serialize(async () => {
    const db = await readDatabase();
    const account = findKey(db, candidate);
    if (!account) return null;
    refreshDay(account);
    await atomicWrite(db);
    return publicAccount(account, true);
  });
}
async function reserve(candidate) {
  return serialize(async () => {
    const db = await readDatabase();
    const account = findKey(db, candidate);
    if (!account) return { error: 'unknown' };
    refreshDay(account);
    if (account.status !== 'Active') return { error: 'disabled' };
    if (account.expiryDate && Date.parse(account.expiryDate) <= Date.now()) return { error: 'expired' };
    if (remaining(account) <= 0) return { error: 'quota' };
    account.used += 1;
    account.lastRequestDate = new Date().toISOString();
    await atomicWrite(db);
    return { account: publicAccount(account), token: crypto.randomUUID() };
  });
}
async function refund(candidate, token) {
  // Token is intentionally request-scoped; reservation count is already serialized.
  if (!candidate || !token) return;
  return serialize(async () => {
    const db = await readDatabase();
    const account = findKey(db, candidate);
    if (!account) return;
    refreshDay(account);
    if (account.used > 0) { account.used -= 1; await atomicWrite(db); }
  });
}
function validateDate(value, field) {
  if (value == null || value === '') return null;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) throw new Error(`${field} must be a valid date`);
  return date.toISOString();
}
async function create(input = {}) {
  return serialize(async () => {
    const db = await readDatabase();
    const plan = input.plan || 'Free';
    if (!['Free', 'Premium'].includes(plan)) throw new Error('plan must be Free or Premium');
    const limit = input.limit == null ? Number(process.env[`${plan.toUpperCase()}_DAILY_LIMIT`] || (plan === 'Free' ? 1000 : 10000)) : Number(input.limit);
    if (!Number.isSafeInteger(limit) || limit < 1) throw new Error('limit must be a positive integer');
    const apikey = `kish_${crypto.randomBytes(32).toString('base64url')}`;
    if (typeof apikey !== 'string' || apikey.length < 8 || apikey.length > 512) throw new Error('apikey must be 8-512 characters');
    if (findKey(db, apikey)) throw new Error('API key already exists');
    if (input.metadata !== undefined && (!input.metadata || typeof input.metadata !== 'object' || Array.isArray(input.metadata))) throw new Error('metadata must be an object');
    const account = {
      apikey, username: String(input.username || '').trim(), plan, status: 'Active', limit,
      used: 0, registeredDate: new Date().toISOString(), expiryDate: validateDate(input.expiryDate, 'expiryDate'),
      lastRequestDate: null, customMessage: String(input.customMessage || '').slice(0, 1000), usageDate: todayUTC(),
      metadata: input.metadata && typeof input.metadata === 'object' && !Array.isArray(input.metadata) ? input.metadata : {}
    };
    if (!account.username || account.username.length > 120) throw new Error('username is required and must be at most 120 characters');
    const id = crypto.createHash('sha256').update(apikey).digest('hex');
    db[id] = account;
    await atomicWrite(db);
    return { id, ...publicAccount(account, true) };
  });
}
function lookupById(db, id) {
  const account = db[id];
  if (!account) throw new Error('API key not found');
  return account;
}
async function list() {
  return serialize(async () => {
    const db = await readDatabase();
    return Object.entries(db).map(([id, account]) => ({ id, ...publicAccount(account), keySuffix: account.apikey.slice(-4) }));
  });
}
async function stats(id) {
  return serialize(async () => { const db = await readDatabase(); return publicAccount(lookupById(db, id)); });
}
async function update(id, changes = {}) {
  return serialize(async () => {
    const db = await readDatabase(); const account = lookupById(db, id);
    if (changes.username !== undefined) { const username = String(changes.username).trim(); if (!username || username.length > 120) throw new Error('Invalid username'); account.username = username; }
    if (changes.plan !== undefined) { if (!['Free', 'Premium'].includes(changes.plan)) throw new Error('plan must be Free or Premium'); account.plan = changes.plan; }
    if (changes.limit !== undefined) { const limit = Number(changes.limit); if (!Number.isSafeInteger(limit) || limit < 1) throw new Error('limit must be a positive integer'); account.limit = limit; }
    if (changes.expiryDate !== undefined) account.expiryDate = validateDate(changes.expiryDate, 'expiryDate');
    if (changes.customMessage !== undefined) account.customMessage = String(changes.customMessage).slice(0, 1000);
    if (changes.status !== undefined) { if (!['Active', 'Disabled'].includes(changes.status)) throw new Error('status must be Active or Disabled'); account.status = changes.status; }
    if (changes.metadata !== undefined) { if (!changes.metadata || typeof changes.metadata !== 'object' || Array.isArray(changes.metadata)) throw new Error('metadata must be an object'); account.metadata = changes.metadata; }
    if (changes.resetUsage === true) { account.used = 0; account.usageDate = todayUTC(); }
    validateAccount(account); await atomicWrite(db); return publicAccount(account);
  });
}
async function remove(id) {
  return serialize(async () => { const db = await readDatabase(); if (!db[id]) throw new Error('API key not found'); delete db[id]; await atomicWrite(db); return true; });
}

module.exports = { DATA_DIR, DATA_FILE, lookup, reserve, refund, create, list, stats, update, remove, todayUTC };
