'use strict';

const axios = require('axios');
const config = require('../config');
const runtimeHealth = require('../services/runtimeHealth');
const apiKeyAuth = require('../middleware/apiKeyAuth');

const CHECK_INTERVAL_MS = Math.max(
    30000,
    Number(process.env.HEALTH_CHECK_INTERVAL_MS) || 30 * 60 * 1000
);

const REQUEST_TIMEOUT_MS = 30000;
const API_KEY = process.env.HEALTH_CHECK_API_KEY || 'kish';

class StatusMonitor {
    constructor() {
        this.endpoints = new Map();
        this.overallStatus = 'OFFLINE';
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

    registerEndpoint(name, routePath, options = {}) {
        this.endpoints.set(name, {
            path: routePath,
            testUrl: options.testUrl || null,
            paramName: options.paramName || 'url',
            extraParams: options.extraParams || {},
            requiredRuntimes: options.requiredRuntimes || [],
            requiredConfig: options.requiredConfig || [],
            configOnly: options.configOnly || false,
            status: 'UNKNOWN',
            lastCheck: null,
            responseTime: null,
            error: 'Health check has not completed'
        });
    }

    getBaseURL() {
        const port = process.env.PORT || config.port || 3000;
        return `http://127.0.0.1:${port}`;
    }

    isSuccessfulResponse(data) {
        if (!data || typeof data !== 'object') {
            return false;
        }

        if (data.success === false) {
            return false;
        }

        if (data.result && typeof data.result === 'object') {
            const result = data.result;

            if (
                result.success === false ||
                result.error ||
                result.status === 'error' ||
                result.ready === false
            ) {
                return false;
            }

            // Upload / AI readiness health check
            if (result.ready === true) {
                return true;
            }

            // DNS checker response
            if (
                result.domain &&
                ['A', 'AAAA', 'MX', 'NS', 'TXT', 'CNAME'].some(
                    record => Array.isArray(result[record])
                )
            ) {
                return true;
            }

            if (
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
            ) {
                return true;
            }
        }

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

    async checkEndpoint(name, endpoint) {
        const startedAt = Date.now();

        try {
            if (!endpoint.testUrl && !endpoint.extraParams) {
                throw new Error('No health-check parameters configured');
            }

            const query = {
                ...(endpoint.extraParams || {})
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
                        'X-API-Key': API_KEY,
                        'X-Kish-Internal-Probe':
                            apiKeyAuth.INTERNAL_PROBE_SECRET,
                        'User-Agent': 'KishAPI-HealthMonitor/1.0'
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
                endpoint.status = 'ACTIVE';
                endpoint.error = null;
                return true;
            }

            endpoint.status = 'OFFLINE';

            endpoint.error =
                response.data?.result?.error ||
                response.data?.result?.message ||
                response.data?.error ||
                response.data?.message ||
                `Endpoint returned HTTP ${response.status}`;

            return false;

        } catch (error) {
            endpoint.status = 'OFFLINE';
            endpoint.lastCheck = new Date();
            endpoint.responseTime = Date.now() - startedAt;

            endpoint.error =
                error.response?.data?.error ||
                error.response?.data?.message ||
                error.message ||
                'Health check failed';

            return false;
        }
    }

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

            this.runtimes = await runtimeHealth.checkRuntimes(runtimeNames);

            const checks = [];

            for (const [name, endpoint] of this.endpoints) {
                checks.push((async () => {
                    const missingRuntime = endpoint.requiredRuntimes.find(
                        runtime => this.runtimes[runtime]?.status !== 'ACTIVE'
                    );

                    if (missingRuntime) {
                        endpoint.status = 'OFFLINE';
                        endpoint.error =
                            this.runtimes[missingRuntime]?.error ||
                            `${missingRuntime} unavailable`;
                        endpoint.lastCheck = new Date();
                        endpoint.responseTime = null;
                        return false;
                    }

                    const missingConfig = endpoint.requiredConfig.find(
                        key => !String(process.env[key] || '').trim()
                    );

                    if (missingConfig) {
                        endpoint.status = 'OFFLINE';
                        endpoint.error = `Missing configuration: ${missingConfig}`;
                        endpoint.lastCheck = new Date();
                        endpoint.responseTime = null;
                        return false;
                    }

                    if (endpoint.configOnly) {
                        endpoint.status = 'ACTIVE';
                        endpoint.error = null;
                        endpoint.lastCheck = new Date();
                        endpoint.responseTime = 0;
                        return true;
                    }

                    return this.checkEndpoint(name, endpoint);
                })());
            }

            const results = await Promise.all(checks);

            const activeCount = results.filter(Boolean).length;
            const total = this.endpoints.size;

            if (total === 0 || activeCount === 0) {
                this.overallStatus = 'OFFLINE';
            } else if (activeCount < total) {
                this.overallStatus = 'PARTIAL';
            } else {
                this.overallStatus = 'ACTIVE';
            }

            this.lastCheck = new Date();
            this.lastCheckDurationMs = Date.now() - startedAt;

            console.log(
                `[Health] ${activeCount}/${total} endpoints active — ${this.overallStatus}`
            );

            return true;

        } catch (error) {
            this.overallStatus = 'OFFLINE';
            this.lastCheck = new Date();
            this.lastCheckDurationMs = Date.now() - startedAt;

            console.error('[Health] Monitor error:', error.message);

            return false;

        } finally {
            this.isChecking = false;
        }
    }

    start() {
        if (this.interval) {
            return;
        }

        this.checkAllEndpoints().catch(error => {
            console.error('[Health] Initial check failed:', error.message);
        });

        this.interval = setInterval(() => {
            this.checkAllEndpoints().catch(error => {
                console.error('[Health] Scheduled check failed:', error.message);
            });
        }, CHECK_INTERVAL_MS);

        this.interval.unref?.();
    }

    stop() {
        if (this.interval) {
            clearInterval(this.interval);
        }

        this.interval = null;
    }

    getStatus() {
        const endpoints = {};

        for (const [name, item] of this.endpoints) {
            endpoints[name] = {
                status: item.status,
                lastCheck: item.lastCheck,
                responseTime:
                    item.responseTime !== null
                        ? `${item.responseTime}ms`
                        : null,
                error: item.error
            };
        }

        const total = this.endpoints.size;
        const activeCount = [...this.endpoints.values()].filter(
            endpoint => endpoint.status === 'ACTIVE'
        ).length;

        return {
            overall: this.overallStatus,
            endpointSummary: {
                total,
                active: activeCount,
                offline: total - activeCount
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

const statusMonitor = new StatusMonitor();

// ============================================================
// DOWNLOAD ENDPOINTS
// ============================================================

const auth = { apikey: API_KEY };

statusMonitor.registerEndpoint('YouTube MP3', '/api/download/ytmp3', {
    testUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    requiredRuntimes: ['yt-dlp', 'deno', 'ffmpeg'],
    extraParams: auth
});

statusMonitor.registerEndpoint('YouTube MP4', '/api/download/ytmp4', {
    testUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    requiredRuntimes: ['yt-dlp', 'deno', 'ffmpeg'],
    extraParams: auth
});

statusMonitor.registerEndpoint('TikTok', '/api/download/tiktok', {
    testUrl: 'https://vt.tiktok.com/ZSGrUu6q1/',
    extraParams: auth
});

statusMonitor.registerEndpoint('Instagram', '/api/download/instagram', {
    testUrl: 'https://www.instagram.com/reel/C9bjQfRprHK',
    requiredRuntimes: ['yt-dlp', 'python'],
    extraParams: auth
});

statusMonitor.registerEndpoint('Facebook', '/api/download/facebook', {
    testUrl: 'https://www.facebook.com/reel/402579285704851',
    requiredRuntimes: ['yt-dlp', 'python'],
    extraParams: auth
});

statusMonitor.registerEndpoint('Twitter', '/api/download/twitter', {
    testUrl: 'https://x.com/premierleague/status/2028994086254842054',
    extraParams: auth
});

// ============================================================
// EPHOTO EFFECTS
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
        {
            testUrl: 'KISH',
            paramName: 'text',
            extraParams: auth
        }
    );
}

// ============================================================
// AI ENDPOINTS
// DarkGo uses free Pollinations -> live probe is safe.
// GPT/Vision are config checks only.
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

// DarkGo uses Pollinations (free) — safe to probe live
statusMonitor.registerEndpoint('Kish DarkGo', '/api/ai/darkgo', {
    testUrl: 'What is the capital of France',
    paramName: 'q',
    extraParams: auth
});

// ============================================================
// TOOLS
// ============================================================

statusMonitor.registerEndpoint('Create QR', '/api/tools/createqr', {
    testUrl: 'Kish Tech',
    paramName: 'query',
    extraParams: auth
});

// AI-backed tools -> use /health routes (zero Cloudflare neurons)
statusMonitor.registerEndpoint('Remove Bg', '/api/tools/removebg/health', {
    extraParams: auth
});

statusMonitor.registerEndpoint('Image Upscaler', '/api/tools/imageupscaler/health', {
    extraParams: auth
});

statusMonitor.registerEndpoint('Photo Editor', '/api/tools/photoeditor/health', {
    extraParams: auth
});

statusMonitor.registerEndpoint('OCR', '/api/tools/ocr', {
    testUrl: 'https://i.imgur.com/2rB1M5k.jpeg',
    extraParams: auth
});

statusMonitor.registerEndpoint('Create Pdf', '/api/tools/topdf', {
    testUrl: 'Kish Tech',
    paramName: 'query',
    extraParams: auth
});

statusMonitor.registerEndpoint('Dns Checker', '/api/tools/dns-check', {
    testUrl: 'google.com',
    paramName: 'domain',
    extraParams: auth
});

statusMonitor.registerEndpoint('Http Headers', '/api/tools/http-headers', {
    testUrl: 'https://api.kishtech.co.ke',
    extraParams: auth
});

statusMonitor.registerEndpoint('Server Check', '/api/tools/server-check', {
    testUrl: 'https://api.kishtech.co.ke',
    extraParams: auth
});

statusMonitor.registerEndpoint('Carbon', '/api/tools/carbon', {
    testUrl: 'console.log(1)',
    paramName: 'code',
    extraParams: auth
});

statusMonitor.registerEndpoint('Fancy', '/api/tools/fancy', {
    testUrl: 'Kish Tech',
    paramName: 'text',
    extraParams: auth
});

// ============================================================
// UPLOAD STORAGE
// This endpoint must return result.ready = true when writable.
// ============================================================

statusMonitor.registerEndpoint(
    'Upload',
    '/api/tools/upload/health',
    {
        extraParams: auth
    }
);

module.exports = statusMonitor;
module.exports.StatusMonitor = StatusMonitor;
