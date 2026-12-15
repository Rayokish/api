'use strict';

const statusMonitor = require('./statusMonitor');

function createHealthObserver(monitor = statusMonitor) {
  return function healthObserver(req, res, next) {
    const startedAt = Date.now();
    const originalJson = res.json;
    res.json = function observedJson(body) {
      try {
        const pathname = new URL(req.originalUrl || req.url, 'http://localhost').pathname;
        monitor.recordOutcome(pathname, res.statusCode, body, Date.now() - startedAt);
      } catch {
        // Health observation must never interfere with the API response.
      }
      return originalJson.call(this, body);
    };
    next();
  };
}

module.exports = createHealthObserver();
module.exports.createHealthObserver = createHealthObserver;
