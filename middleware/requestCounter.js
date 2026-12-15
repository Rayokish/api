'use strict';

const runtimeStats = require('../services/runtimeStats');
const apiKeyAuth = require('./apiKeyAuth');

const EXCLUDED_PATHS = new Set(['/status', '/runtime', '/endpoint-status', '/health', '/health/live', '/health/ready']);

module.exports = function requestCounter(req, res, next) {
  const path = req.path || '';
  const excluded = EXCLUDED_PATHS.has(path) || apiKeyAuth.isInternalProbe(req);
  if (!excluded) runtimeStats.increment();
  next();
};

module.exports.EXCLUDED_PATHS = EXCLUDED_PATHS;
