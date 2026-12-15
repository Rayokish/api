'use strict';

const runtimeHealth = require('../services/runtimeHealth');

function normalizePath(value) {
  const joined = `/${String(value || '').split('/').filter(Boolean).join('/')}`;
  return joined === '/' ? '/' : joined.replace(/\/$/, '');
}

function collectRoutes(app) {
  const routes = new Set();
  function walk(stack, prefix = '') {
    for (const layer of stack || []) {
      if (layer.route) {
        const paths = Array.isArray(layer.route.path) ? layer.route.path : [layer.route.path];
        for (const routePath of paths) routes.add(normalizePath(`${prefix}/${routePath}`));
      } else if (layer.handle?.stack) {
        walk(layer.handle.stack, normalizePath(`${prefix}/${layer.rawPath || ''}`));
      }
    }
  }
  walk(app?.router?.stack || app?._router?.stack || []);
  return routes;
}

class StatusMonitor {
  constructor() {
    this.endpoints = new Map();
    this.overallStatus = 'UNKNOWN';
    this.lastCheck = null;
    this.isChecking = false;
    this.app = null;
    this.interval = null;
    this.runtimes = {};
  }

  registerEndpoint(name, routePath, options = {}) {
    this.endpoints.set(name, {
      path: routePath,
      requiredRuntimes: options.requiredRuntimes || [],
      requiredConfig: options.requiredConfig || [],
      local: options.local === true,
      status: 'UNKNOWN',
      lastCheck: null,
      responseTime: null,
      checkDurationMs: null,
      error: 'No active provider check has been performed'
    });
  }

  setApp(app) {
    this.app = app;
    if (app?.locals?.initialized === true) this.overallStatus = 'ACTIVE';
  }

  async checkAllEndpoints() {
    if (this.isChecking) return false;
    this.isChecking = true;
    const started = Date.now();
    try {
      const runtimeNames = [...new Set([...this.endpoints.values()].flatMap(item => item.requiredRuntimes))];
      const runtimeResults = await runtimeHealth.checkRuntimes(runtimeNames);
      this.runtimes = runtimeResults;
      const registered = collectRoutes(this.app);
      const checkedAt = new Date().toISOString();

      for (const endpoint of this.endpoints.values()) {
        const endpointStarted = Date.now();
        const routeExists = registered.has(normalizePath(endpoint.path));
        const unavailableRuntime = endpoint.requiredRuntimes.find(runtime => runtimeResults[runtime]?.status !== 'ACTIVE');
        const missingConfig = endpoint.requiredConfig.find(key => !String(process.env[key] || '').trim());
        endpoint.lastCheck = checkedAt;
        endpoint.responseTime = null;
        endpoint.registered = routeExists;
        endpoint.dependencies = Object.fromEntries(endpoint.requiredRuntimes.map(key => [key, runtimeResults[key]]));

        if (!routeExists) {
          endpoint.status = 'OFFLINE';
          endpoint.error = 'Endpoint handler is not registered';
        } else if (unavailableRuntime) {
          endpoint.status = 'DEGRADED';
          endpoint.error = runtimeResults[unavailableRuntime]?.error || `${unavailableRuntime} is unavailable`;
        } else if (missingConfig) {
          endpoint.status = 'DEGRADED';
          endpoint.error = `Required configuration ${missingConfig} is missing`;
        } else if (endpoint.local) {
          endpoint.status = 'ACTIVE';
          endpoint.error = null;
        } else {
          endpoint.status = 'UNKNOWN';
          endpoint.error = 'Provider availability is not independently verified; handler was not executed';
        }
        endpoint.checkDurationMs = Date.now() - endpointStarted;
      }

      this.overallStatus = this.app?.locals?.initialized === true ? 'ACTIVE' : 'UNKNOWN';
      this.lastCheck = checkedAt;
      this.lastCheckDurationMs = Date.now() - started;
      this.lastCheckError = null;
      return true;
    } catch (error) {
      this.overallStatus = this.app?.locals?.initialized === true ? 'ACTIVE' : 'UNKNOWN';
      this.lastCheck = new Date().toISOString();
      this.lastCheckError = error.message;
      console.error('[Health] Metadata check failed:', error.message);
      return false;
    } finally {
      this.isChecking = false;
    }
  }

  start(app = this.app) {
    if (app) this.app = app;
    if (this.interval) return;
    this.checkAllEndpoints().catch(() => {});
    const intervalMs = Math.max(10000, Number(process.env.HEALTH_CHECK_INTERVAL_MS) || 30000);
    this.interval = setInterval(() => { this.checkAllEndpoints().catch(() => {}); }, intervalMs);
    this.interval.unref?.();
  }

  stop() {
    if (this.interval) clearInterval(this.interval);
    this.interval = null;
  }

  getStatus() {
    const endpoints = {};
    for (const [name, item] of this.endpoints) {
      endpoints[name] = {
        status: item.status,
        lastCheck: item.lastCheck,
        responseTime: item.responseTime == null ? null : `${item.responseTime}ms`,
        checkDurationMs: item.checkDurationMs,
        error: item.error,
        registered: item.registered ?? null,
        dependencies: item.dependencies || {}
      };
    }
    return {
      overall: this.overallStatus,
      lastCheck: this.lastCheck,
      lastCheckDurationMs: this.lastCheckDurationMs ?? null,
      uptime: process.uptime(),
      runtimes: this.runtimes,
      endpoints
    };
  }

  isActive() { return this.overallStatus === 'ACTIVE'; }
}

const statusMonitor = new StatusMonitor();
statusMonitor.registerEndpoint('YouTube MP3', '/api/download/ytmp3', { requiredRuntimes: ['yt-dlp', 'deno', 'ffmpeg'] });
statusMonitor.registerEndpoint('YouTube MP4', '/api/download/ytmp4', { requiredRuntimes: ['yt-dlp', 'deno', 'ffmpeg'] });
statusMonitor.registerEndpoint('Create QR', '/api/tools/createqr', { local: true });
statusMonitor.registerEndpoint('Remove Bg', '/api/tools/removebg');
statusMonitor.registerEndpoint('Image Upscaler', '/api/tools/imageupscaler');
statusMonitor.registerEndpoint('Photo Editor', '/api/tools/photoeditor');
statusMonitor.registerEndpoint('OCR', '/api/tools/ocr');
statusMonitor.registerEndpoint('Create PDF', '/api/tools/topdf');
statusMonitor.registerEndpoint('DNS Checker', '/api/tools/dns-check');
statusMonitor.registerEndpoint('HTTP Headers', '/api/tools/http-headers');
statusMonitor.registerEndpoint('Server Check', '/api/tools/server-check');
statusMonitor.registerEndpoint('Carbon', '/api/tools/carbon');
statusMonitor.registerEndpoint('Fancy', '/api/tools/fancy');
statusMonitor.registerEndpoint('Tools Index', '/api/tools', { local: true });
statusMonitor.registerEndpoint('Upload', '/api/tools/upload');
statusMonitor.registerEndpoint('Ephoto Effects Index', '/api/ephoto/text-effects', { local: true });
statusMonitor.registerEndpoint('AI Health', '/api/ai/health', { local: true });
statusMonitor.registerEndpoint('TikTok', '/api/download/tiktok');
statusMonitor.registerEndpoint('Instagram', '/api/download/instagram', { requiredRuntimes: ['yt-dlp', 'python'] });
statusMonitor.registerEndpoint('Facebook', '/api/download/facebook', { requiredRuntimes: ['yt-dlp', 'python'] });
statusMonitor.registerEndpoint('Twitter', '/api/download/twitter');
statusMonitor.registerEndpoint('3D Comic', '/api/ephoto/text-effect/comic-3d');
statusMonitor.registerEndpoint('Dragon Ball', '/api/ephoto/text-effect/dragon-ball');
statusMonitor.registerEndpoint('Silver 3D', '/api/ephoto/text-effect/silver-3d');
statusMonitor.registerEndpoint('Colorful Neon', '/api/ephoto/text-effect/colorful-neon');
statusMonitor.registerEndpoint('Kish GPT', '/api/ai/gpt', { requiredConfig: ['GEMINI_API_KEY'] });
statusMonitor.registerEndpoint('Kish GPT-2', '/api/ai/gpt2');
statusMonitor.registerEndpoint('Kish GPT-4', '/api/ai/gpt4');
statusMonitor.registerEndpoint('Kish Vision', '/api/ai/vision');
statusMonitor.registerEndpoint('Kish DarkGo', '/api/ai/darkgo');

module.exports = statusMonitor;
module.exports.StatusMonitor = StatusMonitor;
module.exports.collectRoutes = collectRoutes;
