
'use strict';

const axios = require('axios');
const config = require('../config');
const runtimeHealth = require('../services/runtimeHealth');
const apiKeyAuth = require('./apiKeyAuth');

// ============================================================
// CONFIGURATION
// ============================================================

const CHECK_INTERVAL_MS = Math.max(
    30000,
    Number(process.env.HEALTH_CHECK_INTERVAL_MS) || 5 * 60 * 1000
);

const REQUEST_TIMEOUT_MS = Math.max(
    1000,
    Number(process.env.HEALTH_CHECK_TIMEOUT_MS) || 10000
);

const INTERNAL_PROBE_SECRET = apiKeyAuth.INTERNAL_PROBE_SECRET;

// Only dedicated, lightweight health endpoints should be probed.
// Never execute actual download, AI generation or image-processing jobs.

// ============================================================
// STATUS MONITOR
// ============================================================

class StatusMonitor {
    constructor() {
        this.endpoints = new Map();
        this.overallStatus = 'UNKNOWN';
        this.lastCheck = null;
        this.lastCheckDurationMs = null;
        this.isChecking = false;
        this.interval = null;
        this.runtimes = {};
        this.app = null;
    }

    setApp(app) {
        this.app = app;
    }

    // ========================================================
    // REGISTER ENDPOINT
    // ========================================================

    registerEndpoint(name, routePath, options = {}) {
        this.endpoints.set(name, {
            path: routePath,

            testUrl: options.testUrl || null,
            paramName: options.paramName || 'url',
            extraParams: options.extraParams || {},

            requiredRuntimes: options.requiredRuntimes || [],
            requiredConfig: options.requiredConfig || [],

            configOnly: options.configOnly || false,

            // Only true for dedicated lightweight health routes.
            probe: options.probe === true,

            status: 'UNKNOWN',
            verification: 'not_checked',
            lastCheck: null,
            responseTime: null,
            error: 'Health check has not completed'
        });
    }

    // ========================================================
    // LOCAL API ADDRESS
    // ========================================================

    getBaseURL() {
        const port = process.env.PORT || config.port || 3000;
        return `http://127.0.0.1:${port}`;
    }

    // ========================================================
    // RESPONSE VALIDATION
    // ========================================================

    isSuccessfulResponse(data) {
        if (!data || typeof data !== 'object') {
            return false;
        }

        if (data.success === false) {
            return false;
        }

        const result = data.result;

        if (!result || typeof result !== 'object') {
            return false;
        }

        if (
            result.success === false ||
            result.error ||
            result.status === 'error' ||
            result.ready === false
        ) {
            return false;
        }

        // Upload and storage health checks.
        if (result.ready === true) {
            return data.success === true;
        }

        // DNS checker.
        // Empty DNS records are valid results.
        if (
            data.success === true &&
            typeof result.domain === 'string' &&
            ['A', 'AAAA', 'MX', 'NS', 'TXT', 'CNAME'].some(
                key => Array.isArray(result[key])
            )
        ) {
            return true;
        }

        // Other structured health responses.
        if (
            data.success === true &&
            (
                result.video_url ||
                result.video_urls ||
                result.download_url ||
                result.video ||
                result.hd ||
                result.sd ||
                result.audio_url ||
                result.image_url ||
                result.response ||
                result.text ||
                result.pdf_url ||
                result.styles ||
                result.url ||
                result.online !== undefined
            )
        ) {
            return true;
        }

        // Top-level response compatibility.
        if (
            data.success === true &&
            (
                data.video_url ||
                data.download_url ||
                data.image_url ||
                data.video ||
                data.hd ||
                data.sd ||
                data.response ||
                data.text ||
                data.url
            )
        ) {
            return true;
        }

        return false;
    }

    // ========================================================
    // CHECK CONFIGURATION
    // ========================================================

    checkConfiguration(endpoint) {
        for (const key of endpoint.requiredConfig) {
            if (!String(process.env[key] || '').trim()) {
                return {
                    success: false,
                    error: `Missing configuration: ${key}`
                };
            }
        }

        return { success: true };
    }

    // ========================================================
    // CHECK RUNTIMES
    // ========================================================

    checkRequiredRuntimes(endpoint) {
        for (const runtime of endpoint.requiredRuntimes) {
            if (this.runtimes[runtime]?.status !== 'ACTIVE') {
                return {
                    success: false,
                    error:
                        this.runtimes[runtime]?.error ||
                        `${runtime} unavailable`
                };
            }
        }

        return { success: true };
    }

    // ========================================================
    // UPDATE ENDPOINT STATUS
    // ========================================================

    updateEndpoint(endpoint, status, error = null, verification = 'local') {
        endpoint.status = status;
        endpoint.error = error;
        endpoint.verification = verification;
        endpoint.lastCheck = new Date();
    }

    // ========================================================
    // EXECUTE DEDICATED HEALTH PROBE
    // ========================================================

    async checkEndpoint(name, endpoint) {
        const startedAt = Date.now();

        try {
            const query = {
                ...endpoint.extraParams
            };

            if (endpoint.testUrl) {
                query[endpoint.paramName] = endpoint.testUrl;
            }

            const response = await axios.get(
                `${this.getBaseURL()}${endpoint.path}`,
                {
                    params: query,
                    timeout: REQUEST_TIMEOUT_MS,
                    validateStatus: () => true,

                    headers: {
                        'X-Kish-Internal-Probe': INTERNAL_PROBE_SECRET,
                        'User-Agent': 'KishAPI-HealthMonitor/2.0'
                    }
                }
            );

            endpoint.lastCheck = new Date();
            endpoint.responseTime = Date.now() - startedAt;

            if (
                response.status >= 200 &&
                response.status < 300 &&
                this.isSuccessfulResponse(response.data)
            ) {
                this.updateEndpoint(
                    endpoint,
                    'ACTIVE',
                    null,
                    'health_probe'
                );

                return true;
            }

            const error =
                response.data?.result?.error ||
                response.data?.result?.message ||
                response.data?.error ||
                response.data?.message ||
                `Health endpoint returned HTTP ${response.status}`;

            this.updateEndpoint(
                endpoint,
                'OFFLINE',
                error,
                'health_probe'
            );

            return false;

        } catch (error) {
            endpoint.responseTime = Date.now() - startedAt;

            const message =
                error.response?.data?.error ||
                error.response?.data?.message ||
                error.message ||
                'Health check failed';

            this.updateEndpoint(
                endpoint,
                'OFFLINE',
                message,
                'health_probe'
            );

            return false;
        }
    }

    // ========================================================
    // CHECK ONE ENDPOINT
    // ========================================================

    async checkOne(name, endpoint) {
        const startedAt = Date.now();

        // Configuration validation.
        const configuration = this.checkConfiguration(endpoint);

        if (!configuration.success) {
            endpoint.responseTime = null;

            this.updateEndpoint(
                endpoint,
                'OFFLINE',
                configuration.error,
                'configuration'
            );

            return false;
        }

        // Runtime validation.
        const runtime = this.checkRequiredRuntimes(endpoint);

        if (!runtime.success) {
            endpoint.responseTime = null;

            this.updateEndpoint(
                endpoint,
                'OFFLINE',
                runtime.error,
                'runtime'
            );

            return false;
        }

        // Configuration-only checks do not prove provider availability.
        if (endpoint.configOnly) {
            endpoint.responseTime = Date.now() - startedAt;

            this.updateEndpoint(
                endpoint,
                'READY',
                null,
                'configuration'
            );

            return true;
        }

        // Do not execute real scraper or processing endpoints.
        if (!endpoint.probe) {
            endpoint.responseTime = Date.now() - startedAt;

            const hasRequirements =
                endpoint.requiredRuntimes.length > 0 ||
                endpoint.requiredConfig.length > 0;

            this.updateEndpoint(
                endpoint,
                hasRequirements ? 'READY' : 'UNKNOWN',
                hasRequirements
                    ? null
                    : 'No dedicated health probe or local requirements configured',
                'local_readiness'
            );

            return true;
        }

        return this.checkEndpoint(name, endpoint);
    }

    // ========================================================
    // CHECK ALL ENDPOINTS
    // ========================================================

    async checkAllEndpoints() {
        if (this.isChecking) {
            return false;
        }

        this.isChecking = true;

        const startedAt = Date.now();

        try {
            const runtimeNames = [
                ...new Set(
                    [...this.endpoints.values()].flatMap(
                        endpoint => endpoint.requiredRuntimes
                    )
                )
            ];

            // Check local runtimes once.
            this.runtimes = await runtimeHealth.checkRuntimes(
                runtimeNames
            );

            // Check registered endpoints.
            // Only endpoints explicitly marked probe:true make HTTP requests.
            const results = await Promise.all(
                [...this.endpoints.entries()].map(
                    async ([name, endpoint]) => {
                        try {
                            return await this.checkOne(name, endpoint);
                        } catch (error) {
                            this.updateEndpoint(
                                endpoint,
                                'OFFLINE',
                                error.message || 'Endpoint monitoring failed',
                                'monitor'
                            );

                            return false;
                        }
                    }
                )
            );

            const endpoints = [...this.endpoints.values()];

            const activeCount = endpoints.filter(
                item => item.status === 'ACTIVE'
            ).length;

            const readyCount = endpoints.filter(
                item => item.status === 'READY'
            ).length;

            const offlineCount = endpoints.filter(
                item => item.status === 'OFFLINE'
            ).length;

            const unknownCount = endpoints.filter(
                item => item.status === 'UNKNOWN'
            ).length;

            const total = endpoints.length;

            // Overall health must not claim ACTIVE if some services
            // have not actually been verified.
            if (total === 0) {
                this.overallStatus = 'OFFLINE';
            } else if (
                activeCount === total
            ) {
                this.overallStatus = 'ACTIVE';
            } else if (
                activeCount === 0 &&
                readyCount === 0 &&
                unknownCount === 0
            ) {
                this.overallStatus = 'OFFLINE';
            } else if (
                activeCount === 0 &&
                offlineCount === 0
            ) {
                this.overallStatus = 'UNKNOWN';
            } else {
                this.overallStatus = 'PARTIAL';
            }

            this.lastCheck = new Date();
            this.lastCheckDurationMs = Date.now() - startedAt;

            console.log(
                `[Health] ` +
                `${activeCount} active, ` +
                `${readyCount} ready, ` +
                `${offlineCount} offline, ` +
                `${unknownCount} unknown ` +
                `— ${this.overallStatus}`
            );

            return results.every(result => result !== undefined);

        } catch (error) {
            this.overallStatus = 'OFFLINE';

            this.lastCheck = new Date();
            this.lastCheckDurationMs = Date.now() - startedAt;

            console.error(
                '[Health] Monitor error:',
                error.message
            );

            return false;

        } finally {
            this.isChecking = false;
        }
    }

    // ========================================================
    // START MONITOR
    // ========================================================

    start() {
        if (this.interval) {
            return;
        }

        this.checkAllEndpoints().catch(error => {
            console.error(
                '[Health] Initial check failed:',
                error.message
            );
        });

        this.interval = setInterval(() => {
            this.checkAllEndpoints().catch(error => {
                console.error(
                    '[Health] Scheduled check failed:',
                    error.message
                );
            });
        }, CHECK_INTERVAL_MS);

        this.interval.unref?.();

        console.log(
            `[Health] Monitor started. Interval: ${CHECK_INTERVAL_MS}ms`
        );
    }

    // ========================================================
    // STOP MONITOR
    // ========================================================

    stop() {
        if (this.interval) {
            clearInterval(this.interval);
        }

        this.interval = null;
    }

    // ========================================================
    // GET STATUS
    // ========================================================

    getStatus() {
        const endpoints = {};

        for (const [name, item] of this.endpoints) {
            endpoints[name] = {
                status: item.status,
                verification: item.verification,
                lastCheck: item.lastCheck,

                responseTime:
                    item.responseTime !== null
                        ? `${item.responseTime}ms`
                        : null,

                error: item.error
            };
        }

        const items = [...this.endpoints.values()];

        const active = items.filter(
            item => item.status === 'ACTIVE'
        ).length;

        const ready = items.filter(
            item => item.status === 'READY'
        ).length;

        const offline = items.filter(
            item => item.status === 'OFFLINE'
        ).length;

        const unknown = items.filter(
            item => item.status === 'UNKNOWN'
        ).length;

        return {
            overall: this.overallStatus,

            endpointSummary: {
                total: items.length,
                active,
                ready,
                offline,
                unknown
            },

            lastCheck: this.lastCheck,
            lastCheckDurationMs: this.lastCheckDurationMs,
            uptime: process.uptime(),

            runtimes: this.runtimes,
            endpoints
        };
    }

    isActive() {
        return this.overallStatus === 'ACTIVE';
    }
}

// ============================================================
// REGISTER ENDPOINTS
// ============================================================

const statusMonitor = new StatusMonitor();

// ============================================================
// DOWNLOAD ENDPOINTS
// No live scraper requests.
// ============================================================

statusMonitor.registerEndpoint('YouTube MP3', '/api/download/ytmp3', {
    requiredRuntimes: ['yt-dlp', 'deno', 'ffmpeg']
});

statusMonitor.registerEndpoint('YouTube MP4', '/api/download/ytmp4', {
    requiredRuntimes: ['yt-dlp', 'deno', 'ffmpeg']
});

statusMonitor.registerEndpoint('TikTok', '/api/download/tiktok', {});

statusMonitor.registerEndpoint('Instagram', '/api/download/instagram', {
    requiredRuntimes: ['yt-dlp', 'python']
});

statusMonitor.registerEndpoint('Facebook', '/api/download/facebook', {
    requiredRuntimes: ['yt-dlp', 'python']
});

statusMonitor.registerEndpoint('Twitter', '/api/download/twitter', {});

// ============================================================
// EPHOTO EFFECTS
// No live generation requests.
// ============================================================

for (const [name, effect] of [
    ['3D Comic', 'comic-3d'],
    ['Dragon Ball', 'dragon-ball'],
    ['Silver 3D', 'silver-3d'],
    ['Colorful Neon', 'colorful-neon']
]) {
    statusMonitor.registerEndpoint(
        name,
        `/api/ephoto/text-effect/${effect}`,
        {}
    );
}

// ============================================================
// AI ENDPOINTS
// Configuration readiness only.
// READY does not mean Gemini is responding.
// ============================================================

statusMonitor.registerEndpoint('Kish GPT', '/api/ai/gpt', {
    configOnly: true,
    requiredConfig: ['GEMINI_API_KEY']
});

statusMonitor.registerEndpoint('Kish GPT-2', '/api/ai/gpt2', {
    configOnly: true,
    requiredConfig: ['GEMINI_API_KEY']
});

statusMonitor.registerEndpoint('Kish GPT-4', '/api/ai/gpt4', {
    configOnly: true,
    requiredConfig: ['GEMINI_API_KEY']
});

statusMonitor.registerEndpoint('Kish Vision', '/api/ai/vision', {
    configOnly: true,
    requiredConfig: ['GEMINI_API_KEY']
});

statusMonitor.registerEndpoint('Kish DarkGo', '/api/ai/darkgo', {});

// ============================================================
// TOOLS
// No expensive processing requests.
// ============================================================

statusMonitor.registerEndpoint('Create QR', '/api/tools/createqr', {});

statusMonitor.registerEndpoint('Remove Bg', '/api/tools/removebg', {});

statusMonitor.registerEndpoint('Image Upscaler', '/api/tools/imageupscaler', {});

statusMonitor.registerEndpoint('Photo Editor', '/api/tools/photoeditor', {});

statusMonitor.registerEndpoint('OCR', '/api/tools/ocr', {});

statusMonitor.registerEndpoint('Create Pdf', '/api/tools/topdf', {});

// DNS is lightweight and can be safely checked directly.
statusMonitor.registerEndpoint('Dns Checker', '/api/tools/dns-check', {
    testUrl: 'google.com',
    paramName: 'domain',
    probe: true
});

statusMonitor.registerEndpoint('Http Headers', '/api/tools/http-headers', {});

statusMonitor.registerEndpoint('Server Check', '/api/tools/server-check', {});

statusMonitor.registerEndpoint('Carbon', '/api/tools/carbon', {});

statusMonitor.registerEndpoint('Fancy', '/api/tools/fancy', {});

// ============================================================
// UPLOAD STORAGE
// Dedicated health route only.
// Must return result.ready = true when storage is writable.
// ============================================================

statusMonitor.registerEndpoint(
    'Upload',
    '/api/tools/upload/health',
    {
        probe: true
    }
);

// ============================================================
// EXPORT
// ============================================================

module.exports = statusMonitor;
module.exports.StatusMonitor = StatusMonitor;
