'use strict';

const https = require('https');
const tls = require('tls');
const dns = require('dns').promises;
const runtimeHealth = require('../services/runtimeHealth');

const CHECK_INTERVAL_MS = Math.max(30000, Number(process.env.HEALTH_CHECK_INTERVAL_MS) || 5 * 60 * 1000);
const INITIAL_CHECK_DELAY_MS = Math.max(0, Number(process.env.HEALTH_CHECK_INITIAL_DELAY_MS) || 15000);
const REQUEST_TIMEOUT_MS = Math.max(500, Number(process.env.HEALTH_CHECK_TIMEOUT_MS) || 5000);
const HEALTH_TARGET_URL = process.env.HEALTH_CHECK_TARGET_URL || 'https://api.kishtech.co.ke';
const MAX_CONCURRENCY = Math.max(1, Math.min(8, Number(process.env.HEALTH_CHECK_BATCH_SIZE) || 4));
const STALE_AFTER_MS = Math.max(CHECK_INTERVAL_MS * 2, Number(process.env.HEALTH_CHECK_STALE_MS) || 15 * 60 * 1000);
const STATUS = Object.freeze({ ONLINE: 'ONLINE', OFFLINE: 'OFFLINE', UNKNOWN: 'UNKNOWN' });

function checkTlsConnectivity(hostname, timeoutMs = REQUEST_TIMEOUT_MS) {
    return new Promise((resolve, reject) => {
        let settled = false;
        const finish = (error) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            socket.destroy();
            if (error) reject(error);
            else resolve();
        };
        const timer = setTimeout(() => finish(new Error(`TLS connection to ${hostname} timed out after ${timeoutMs}ms`)), timeoutMs);
        timer.unref?.();
        const socket = tls.connect({ host: hostname, port: 443, servername: hostname, rejectUnauthorized: true });
        socket.once('secureConnect', () => finish());
        socket.once('error', error => finish(new Error(`${hostname}: ${error.message}`)));
    });
}

function checkLocalModule(modulePath) {
    require.resolve(modulePath);
    return `Local module ${modulePath} is available`;
}

function checkTargetRoot(urlString, timeoutMs = REQUEST_TIMEOUT_MS) {
    return new Promise((resolve, reject) => {
        let request;
        let settled = false;
        let timer;
        const finish = (error, result) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            if (request) request.destroy();
            if (error) reject(error);
            else resolve(result);
        };
        let url;
        try {
            url = new URL(urlString);
            if (url.protocol !== 'https:' || url.pathname !== '/' || url.search || url.hash || url.username || url.password) {
                throw new Error('Health target must be an HTTPS origin root without credentials, query, or fragment');
            }
        } catch (error) { reject(error); return; }
        timer = setTimeout(() => finish(new Error(`Health target timed out after ${timeoutMs}ms`)), timeoutMs);
        timer.unref?.();
        request = https.get(url, {
            headers: { Accept: '*/*', Range: 'bytes=0-0', 'Accept-Encoding': 'identity', 'User-Agent': 'KishAPI-HealthMonitor/1.0' }
        }, response => finish(null, { statusCode: response.statusCode, headers: response.headers }));
        request.on('error', error => finish(error));
    });
}

function httpsGetJson(url, timeoutMs) {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => request.destroy(new Error(`Health check timed out after ${timeoutMs}ms`)), timeoutMs);
        timer.unref?.();
        const request = https.get(url, { headers: { Accept: 'application/json', 'User-Agent': 'KishAPI-HealthMonitor/1.0' } }, response => {
            let body = '';
            response.setEncoding('utf8');
            response.on('data', chunk => {
                body += chunk;
                if (body.length > 1024 * 1024) request.destroy(new Error('Provider health response exceeded 1 MiB'));
            });
            response.on('end', () => {
                clearTimeout(timer);
                if (response.statusCode < 200 || response.statusCode >= 300) {
                    return reject(new Error(`Provider returned HTTP ${response.statusCode}`));
                }
                try { resolve(JSON.parse(body)); }
                catch { reject(new Error('Provider returned invalid JSON')); }
            });
        });
        request.on('error', error => { clearTimeout(timer); reject(error); });
    });
}

class StatusMonitor {
    constructor() {
        this.endpoints = new Map();
        this.overallStatus = STATUS.UNKNOWN;
        this.lastCheck = null;
        this.lastCheckDurationMs = null;
        this.isChecking = false;
        this.interval = null;
        this.initialTimeout = null;
        this.runtimes = {};
        this.app = null;
        this.connectivityChecks = new Map();
        this.targetChecks = new Map();
    }

    setApp(app) { this.app = app; }

    registerEndpoint(name, routePath, options = {}) {
        this.endpoints.set(name, {
            path: routePath,
            requiredRuntimes: options.requiredRuntimes || [],
            requiredConfig: options.requiredConfig || [],
            checkType: options.checkType || 'unsupported',
            providerHost: options.providerHost || null,
            localCheck: options.localCheck || null,
            status: STATUS.UNKNOWN,
            lastCheck: null,
            responseTime: null,
            error: 'No safe, non-consuming health check is available',
            lastObservedAt: null
        });
    }

    registerProvider(name, check) {
        this.endpoints.set(name, {
            path: null,
            requiredRuntimes: [],
            requiredConfig: [],
            checkType: 'provider',
            check,
            status: STATUS.UNKNOWN,
            lastCheck: null,
            responseTime: null,
            error: 'Health check has not completed',
            lastObservedAt: null
        });
    }

    async checkProvider(endpoint) {
        const apiKey = String(process.env.GEMINI_API_KEY || '').trim();
        if (!apiKey) {
            const error = new Error('GEMINI_API_KEY is not configured; provider status cannot be verified');
            error.code = 'HEALTH_UNVERIFIABLE';
            throw error;
        }
        const url = new URL('https://generativelanguage.googleapis.com/v1beta/models');
        url.searchParams.set('key', apiKey);
        const data = await httpsGetJson(url, REQUEST_TIMEOUT_MS);
        if (!Array.isArray(data.models)) throw new Error('Provider response did not include a models list');
        return `${data.models.length} models listed`;
    }

    async checkEndpoint(name, endpoint) {
        const startedAt = Date.now();
        const missingConfig = (endpoint.requiredConfig || []).find(key => !String(process.env[key] || '').trim());
        const missingRuntime = endpoint.requiredRuntimes.find(runtime => this.runtimes[runtime]?.status === STATUS.OFFLINE);
        if (missingRuntime) {
            endpoint.status = STATUS.OFFLINE;
            endpoint.lastCheck = new Date();
            endpoint.responseTime = Date.now() - startedAt;
            endpoint.error = `${missingRuntime}: ${this.runtimes[missingRuntime].error || 'runtime check failed'}`;
            endpoint.lastObservedAt = null;
            return;
        }
        if (endpoint.lastObservedAt && Date.now() - endpoint.lastObservedAt.getTime() <= STALE_AFTER_MS) return;
        endpoint.lastCheck = new Date();
        endpoint.responseTime = null;
        endpoint.status = STATUS.UNKNOWN;
        endpoint.error = null;
        try {
            if (endpoint.checkType === 'provider') {
                endpoint.detail = await this.checkProvider(endpoint);
                endpoint.status = STATUS.ONLINE;
            } else if (endpoint.checkType === 'connectivity') {
                let probe = this.connectivityChecks.get(endpoint.providerHost);
                if (!probe) {
                    probe = checkTlsConnectivity(endpoint.providerHost);
                    this.connectivityChecks.set(endpoint.providerHost, probe);
                }
                await probe;
                endpoint.detail = `TLS connectivity to ${endpoint.providerHost} verified; no API operation was executed`;
                if (missingConfig) {
                    endpoint.status = STATUS.UNKNOWN;
                    endpoint.error = `Provider is reachable, but service cannot be verified without configuration: ${missingConfig}`;
                } else {
                    endpoint.status = STATUS.ONLINE;
                }
            } else if (endpoint.checkType === 'connectivity-observed') {
                let probe = this.connectivityChecks.get(endpoint.providerHost);
                if (!probe) {
                    probe = checkTlsConnectivity(endpoint.providerHost);
                    this.connectivityChecks.set(endpoint.providerHost, probe);
                }
                await probe;
                endpoint.detail = `TLS connectivity to ${endpoint.providerHost} verified; feature operation was not executed`;
                endpoint.status = STATUS.UNKNOWN;
                endpoint.error = 'Provider is reachable, but extraction health requires an observed real request';
            } else if (endpoint.checkType === 'dns') {
                await dns.lookup('example.com');
                endpoint.detail = 'System DNS lookup succeeded';
                endpoint.status = STATUS.ONLINE;
            } else if (endpoint.checkType === 'local' && typeof endpoint.localCheck === 'function') {
                endpoint.detail = await endpoint.localCheck();
                endpoint.status = STATUS.ONLINE;
            } else if (endpoint.checkType === 'target-root') {
                let probe = this.targetChecks.get(HEALTH_TARGET_URL);
                if (!probe) {
                    probe = checkTargetRoot(HEALTH_TARGET_URL);
                    this.targetChecks.set(HEALTH_TARGET_URL, probe);
                }
                const result = await probe;
                if (result.statusCode < 200 || result.statusCode >= 400) {
                    throw new Error(`Configured health target returned HTTP ${result.statusCode}`);
                }
                endpoint.detail = `Configured HTTPS origin responded with HTTP ${result.statusCode}; response body was not read`;
                endpoint.status = STATUS.ONLINE;
            } else {
                const missingRuntime = endpoint.requiredRuntimes.find(runtime => this.runtimes[runtime]?.status === STATUS.OFFLINE);
                if (missingRuntime) {
                    endpoint.status = STATUS.OFFLINE;
                    endpoint.error = `${missingRuntime}: ${this.runtimes[missingRuntime].error || 'runtime check failed'}`;
                } else {
                    endpoint.status = STATUS.UNKNOWN;
                    endpoint.error = endpoint.requiredRuntimes.some(runtime => this.runtimes[runtime]?.status !== STATUS.ONLINE)
                        ? 'Required runtime status is not verified'
                        : 'Feature operation intentionally not executed; no safe health check is available';
                }
            }
        } catch (error) {
            endpoint.status = error.code === 'HEALTH_UNVERIFIABLE' ? STATUS.UNKNOWN : STATUS.OFFLINE;
            endpoint.error = error.message || 'Health check failed';
        } finally {
            endpoint.responseTime = Date.now() - startedAt;
            endpoint.lastCheck = new Date();
        }
    }

    // Observe actual customer traffic only; scheduled monitoring never invokes service routes.
    recordOutcome(routePath, httpStatus, body, responseTime) {
        const endpoint = [...this.endpoints.values()].find(item => item.path === routePath);
        if (!endpoint || /\/health(?:\/|$)/.test(routePath)) return;
        if (httpStatus >= 500) {
            endpoint.status = STATUS.OFFLINE;
            const extractionFailure = /YouTube player extraction failed|YouTube JavaScript challenge failed/i.test(
                String(body?.error || body?.result?.error || body?.message || '')
            );
            endpoint.error = extractionFailure
                ? 'Observed YouTube extraction failure; check yt-dlp, EJS components, and Deno'
                : `Observed HTTP ${httpStatus} from a real request`;
        } else if (httpStatus >= 200 && httpStatus < 400 && body?.success === true && body?.result?.ready !== false) {
            endpoint.status = STATUS.ONLINE;
            endpoint.error = null;
        } else return;
        endpoint.lastCheck = new Date();
        endpoint.lastObservedAt = endpoint.lastCheck;
        endpoint.responseTime = Number.isFinite(responseTime) ? responseTime : null;
        this.updateOverallStatus();
    }

    async runLimited(names, limit, worker) {
        let cursor = 0;
        const workers = Array.from({ length: Math.min(limit, names.length) }, async () => {
            while (cursor < names.length) {
                const index = cursor++;
                const name = names[index];
                try {
                    await worker(name);
                } catch (error) {
                    const endpoint = this.endpoints.get(name);
                    if (!endpoint) continue;
                    endpoint.status = STATUS.OFFLINE;
                    endpoint.lastCheck = new Date();
                    endpoint.responseTime = null;
                    endpoint.error = error.message || 'Health check failed';
                }
            }
        });
        await Promise.all(workers);
    }

    async checkAllEndpoints() {
        if (this.isChecking) return false;
        this.isChecking = true;
        const startedAt = Date.now();
        try {
            this.connectivityChecks = new Map();
            this.targetChecks = new Map();
            const runtimeNames = [...new Set([...this.endpoints.values()].flatMap(endpoint => endpoint.requiredRuntimes))];
            this.runtimes = await runtimeHealth.checkRuntimes(runtimeNames);
            await this.runLimited([...this.endpoints.keys()], MAX_CONCURRENCY, name => this.checkEndpoint(name, this.endpoints.get(name)));
            this.updateOverallStatus();
            this.lastCheck = new Date();
            this.lastCheckDurationMs = Date.now() - startedAt;
            const onlineCount = [...this.endpoints.values()].filter(item => item.status === STATUS.ONLINE).length;
            console.log(`[Health] ${onlineCount}/${this.endpoints.size} services verified ONLINE — ${this.overallStatus}`);
            return true;
        } catch (error) {
            this.overallStatus = STATUS.UNKNOWN;
            this.lastCheck = new Date();
            this.lastCheckDurationMs = Date.now() - startedAt;
            console.error('[Health] Monitor cycle failed:', error.message);
            for (const endpoint of this.endpoints.values()) {
                if (!endpoint.lastCheck) {
                    endpoint.status = STATUS.UNKNOWN;
                    endpoint.lastCheck = this.lastCheck;
                    endpoint.responseTime = Date.now() - startedAt;
                    endpoint.error = `Monitoring cycle failed: ${error.message}`;
                }
            }
            return false;
        } finally {
            this.isChecking = false;
        }
    }

    updateOverallStatus() {
        const states = [...this.endpoints.values()].map(item => item.status);
        const online = states.filter(state => state === STATUS.ONLINE).length;
        const offline = states.filter(state => state === STATUS.OFFLINE).length;
        const unknown = states.length - online - offline;
        if (states.length && online === states.length) this.overallStatus = STATUS.ONLINE;
        else if (online > 0 && (offline > 0 || unknown > 0)) this.overallStatus = 'PARTIAL';
        else if (offline === states.length && states.length > 0) this.overallStatus = STATUS.OFFLINE;
        else this.overallStatus = STATUS.UNKNOWN;
    }

    markStaleResults() {
        const now = Date.now();
        for (const endpoint of this.endpoints.values()) {
            if (!endpoint.lastCheck || now - new Date(endpoint.lastCheck).getTime() > STALE_AFTER_MS) {
                endpoint.status = STATUS.UNKNOWN;
                endpoint.error = endpoint.lastCheck ? 'Health result is stale' : 'Health check has not completed';
            }
        }
        this.updateOverallStatus();
    }

    start() {
        if (this.interval || this.initialTimeout) return;
        const runInitial = () => {
            this.initialTimeout = null;
            this.checkAllEndpoints().catch(error => console.error('[Health] Initial check failed:', error.message));
        };
        if (INITIAL_CHECK_DELAY_MS > 0) {
            this.initialTimeout = setTimeout(runInitial, INITIAL_CHECK_DELAY_MS);
            this.initialTimeout.unref?.();
        } else runInitial();
        this.interval = setInterval(() => {
            this.markStaleResults();
            this.checkAllEndpoints().catch(error => console.error('[Health] Scheduled check failed:', error.message));
        }, CHECK_INTERVAL_MS);
        this.interval.unref?.();
    }

    stop() {
        if (this.initialTimeout) clearTimeout(this.initialTimeout);
        if (this.interval) clearInterval(this.interval);
        this.initialTimeout = null;
        this.interval = null;
    }

    getStatus() {
        this.markStaleResults();
        const endpoints = {};
        for (const [name, item] of this.endpoints) {
            endpoints[name] = {
                status: item.status,
                lastCheck: item.lastCheck,
                responseTime: item.responseTime !== null ? `${item.responseTime}ms` : null,
                error: item.error,
                registered: Boolean(item.path),
                lastObservedAt: item.lastObservedAt
            };
        }
        const states = [...this.endpoints.values()].map(item => item.status);
        const online = states.filter(status => status === STATUS.ONLINE).length;
        const offline = states.filter(status => status === STATUS.OFFLINE).length;
        const unknown = states.length - online - offline;
        return {
            overall: this.overallStatus,
            endpointSummary: { total: states.length, active: online, online, offline, unknown },
            lastCheck: this.lastCheck,
            lastCheckDurationMs: this.lastCheckDurationMs,
            uptime: process.uptime(),
            runtimes: this.runtimes,
            endpoints
        };
    }

    isActive() { return this.getStatus().overall === STATUS.ONLINE; }
}

const statusMonitor = new StatusMonitor();
const runtimeDependencies = {
    'YouTube MP3': ['yt-dlp', 'deno', 'ffmpeg'],
    'YouTube MP4': ['yt-dlp', 'deno', 'ffmpeg'],
    Instagram: ['yt-dlp', 'python'],
    Facebook: ['yt-dlp', 'python']
};
const automaticChecks = {
    'YouTube MP3': { checkType: 'connectivity-observed', providerHost: 'www.youtube.com' },
    'YouTube MP4': { checkType: 'connectivity-observed', providerHost: 'www.youtube.com' },
    TikTok: { checkType: 'connectivity', providerHost: 'www.tiktok.com' },
    Instagram: { checkType: 'connectivity', providerHost: 'www.instagram.com' },
    Facebook: { checkType: 'connectivity', providerHost: 'www.facebook.com' },
    Twitter: { checkType: 'connectivity', providerHost: 'twitsave.com' },
    '3D Comic': { checkType: 'connectivity', providerHost: 'en.ephoto360.com' },
    'Dragon Ball': { checkType: 'connectivity', providerHost: 'en.ephoto360.com' },
    'Silver 3D': { checkType: 'connectivity', providerHost: 'en.ephoto360.com' },
    'Colorful Neon': { checkType: 'connectivity', providerHost: 'en.ephoto360.com' },
    'Kish GPT': { checkType: 'provider' },
    'Kish GPT-2': { checkType: 'connectivity', providerHost: 'gen.pollinations.ai', requiredConfig: ['POLLINATIONS_API_KEY'] },
    'Kish GPT-4': { checkType: 'connectivity', providerHost: 'gen.pollinations.ai', requiredConfig: ['POLLINATIONS_API_KEY'] },
    'Kish Vision': { checkType: 'connectivity', providerHost: 'gen.pollinations.ai', requiredConfig: ['POLLINATIONS_API_KEY'] },
    'Kish DarkGo': { checkType: 'connectivity', providerHost: 'gen.pollinations.ai', requiredConfig: ['POLLINATIONS_API_KEY'] },
    'Create QR': { checkType: 'local', localCheck: () => { require.resolve('../scrapers/tools/createqr'); require.resolve('qrcode'); return 'QR code module is available'; } },
    'Remove Bg': { checkType: 'connectivity', providerHost: 'clearbackdrop.com', requiredConfig: ['CLEARBACKDROP_API_KEY'] },
    'Image Upscaler': { checkType: 'connectivity', providerHost: 'api.kavel.ai' },
    'Photo Editor': { checkType: 'connectivity', providerHost: 'api.cloudflare.com', requiredConfig: ['CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID'] },
    OCR: { checkType: 'connectivity', providerHost: 'api.ocr.space', requiredConfig: ['OCR_SPACE_API_KEY'] },
    'Create Pdf': { checkType: 'connectivity', providerHost: 'mintpdf.dev' },
    'Dns Checker': { checkType: 'dns' },
    'Http Headers': { checkType: 'target-root' },
    'Server Check': { checkType: 'target-root' },
    Carbon: { checkType: 'connectivity', providerHost: 'ray.tinte.dev' },
    Fancy: { checkType: 'local', localCheck: () => checkLocalModule('../scrapers/tools/fancy') },
    Upload: { checkType: 'local', localCheck: async () => {
        const storage = await require('../scrapers/tools/upload').checkUploadStorage();
        if (!storage.ready) throw new Error(storage.error || 'Upload storage is not writable');
        return `Upload storage is writable (${storage.storage})`;
    } }
};
const serviceNames = [
    'YouTube MP3', 'YouTube MP4', 'TikTok', 'Instagram', 'Facebook', 'Twitter',
    '3D Comic', 'Dragon Ball', 'Silver 3D', 'Colorful Neon',
    'Kish GPT', 'Kish GPT-2', 'Kish GPT-4', 'Kish Vision', 'Kish DarkGo',
    'Create QR', 'Remove Bg', 'Image Upscaler', 'Photo Editor', 'OCR', 'Create Pdf',
    'Dns Checker', 'Http Headers', 'Server Check', 'Carbon', 'Fancy', 'Upload'
];
const routePaths = {
    'YouTube MP3': '/api/download/ytmp3', 'YouTube MP4': '/api/download/ytmp4',
    TikTok: '/api/download/tiktok', Instagram: '/api/download/instagram',
    Facebook: '/api/download/facebook', Twitter: '/api/download/twitter',
    '3D Comic': '/api/ephoto/text-effect/comic-3d',
    'Dragon Ball': '/api/ephoto/text-effect/dragon-ball',
    'Silver 3D': '/api/ephoto/text-effect/silver-3d',
    'Colorful Neon': '/api/ephoto/text-effect/colorful-neon',
    'Kish GPT': '/api/ai/gpt', 'Kish GPT-2': '/api/ai/gpt2',
    'Kish GPT-4': '/api/ai/gpt4', 'Kish Vision': '/api/ai/vision',
    'Kish DarkGo': '/api/ai/darkgo', 'Create QR': '/api/tools/createqr',
    'Remove Bg': '/api/tools/removebg',
    'Image Upscaler': '/api/tools/imageupscaler',
    'Photo Editor': '/api/tools/photoeditor', OCR: '/api/tools/ocr',
    'Create Pdf': '/api/tools/topdf', 'Dns Checker': '/api/tools/dns-check',
    'Http Headers': '/api/tools/http-headers', 'Server Check': '/api/tools/server-check',
    Carbon: '/api/tools/carbon', Fancy: '/api/tools/fancy', Upload: '/api/tools/upload'
};
for (const name of serviceNames) {
    statusMonitor.registerEndpoint(name, routePaths[name], {
        requiredRuntimes: runtimeDependencies[name] || [],
        ...(automaticChecks[name] || {})
    });
}
statusMonitor.registerProvider('Gemini Provider', () => statusMonitor.checkProvider());

module.exports = statusMonitor;
module.exports.StatusMonitor = StatusMonitor;
module.exports.STATUS = STATUS;
