'use strict';

const express = require('express');
const crypto = require('crypto');
const router = express.Router();
const service = require('../services/apiKeyService');
const creator = require('../config').creator;

function equalSecret(a, b) {
  const left = Buffer.from(String(a || ''));
  const right = Buffer.from(String(b || ''));
  return left.length === right.length && left.length > 0 && crypto.timingSafeEqual(left, right);
}
router.use((req, res, next) => {
  const expected = process.env.ADMIN_SECRET;
  if (!expected) return res.status(503).json({ status: 503, success: false, creator, message: 'Admin management is not configured' });
  if (!equalSecret(req.get('x-admin-secret'), expected)) return res.status(401).json({ status: 401, success: false, creator, message: 'Admin authentication required' });
  next();
});
function sendError(res, error) {
  const status = /not found/i.test(error.message) ? 404 : 400;
  return res.status(status).json({ status, success: false, creator, message: error.message });
}
router.get('/keys', async (_req, res) => {
  try { res.json({ status: 200, success: true, creator, result: await service.list() }); }
  catch (error) { sendError(res, error); }
});
router.post('/keys', async (req, res) => {
  try { const result = await service.create(req.body); res.status(201).json({ status: 201, success: true, creator, result }); }
  catch (error) { sendError(res, error); }
});
router.get('/keys/:id/stats', async (req, res) => {
  if (!/^[a-f0-9]{64}$/.test(req.params.id)) return sendError(res, new Error('API key not found'));
  try { res.json({ status: 200, success: true, creator, result: await service.stats(req.params.id) }); }
  catch (error) { sendError(res, error); }
});
router.patch('/keys/:id', async (req, res) => {
  if (!/^[a-f0-9]{64}$/.test(req.params.id)) return sendError(res, new Error('API key not found'));
  try { res.json({ status: 200, success: true, creator, result: await service.update(req.params.id, req.body) }); }
  catch (error) { sendError(res, error); }
});
router.delete('/keys/:id', async (req, res) => {
  if (!/^[a-f0-9]{64}$/.test(req.params.id)) return sendError(res, new Error('API key not found'));
  try { await service.remove(req.params.id); res.json({ status: 200, success: true, creator, message: 'API key deleted' }); }
  catch (error) { sendError(res, error); }
});
module.exports = router;
