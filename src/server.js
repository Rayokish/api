'use strict';

const http = require('http');
const app = require('./app');
const config = require('./config');
const logger = require('./utils/logger');
const health = require('./monitoring/health');
const download = require('./services/download.service');

const server = http.createServer(app);
server.keepAliveTimeout = 65_000;
server.headersTimeout = 66_000;

server.listen(config.app.port, '0.0.0.0', () => {
  logger.info('GHOST API listening', {
    port: config.app.port,
    environment: config.app.env,
    version: config.app.version,
    publicBaseUrl: config.app.publicBaseUrl || '(derived from request)',
    generatedTokenSecret: config.token.generatedSecret,
  });
  health.start();
  const cleanupTimer = setInterval(() => download.cleanupCache().catch((error) => logger.warn('Cache cleanup failed', { message: error.message })), 10 * 60_000);
  cleanupTimer.unref?.();
});

let shuttingDown = false;
function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info('Graceful shutdown started', { signal });
  health.stop();
  const forceTimer = setTimeout(() => process.exit(1), 10_000);
  forceTimer.unref?.();
  server.close(async (error) => {
    if (error) logger.error('HTTP server close failed', { message: error.message });
    try { await download.cleanupCache(); } catch (cleanupError) { logger.warn('Cache cleanup failed', { message: cleanupError.message }); }
    clearTimeout(forceTimer);
    process.exit(error ? 1 : 0);
  });
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('unhandledRejection', (reason) => logger.error('Unhandled promise rejection', { message: reason?.message || String(reason) }));
process.on('uncaughtException', (error) => {
  logger.error('Uncaught exception', { message: error.message, stack: error.stack });
  shutdown('uncaughtException');
});

module.exports = { server, shutdown };
