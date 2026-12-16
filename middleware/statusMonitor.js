
'use strict';

const axios = require('axios');
const config = require('../config');
const runtimeHealth = require('../services/runtimeHealth');

const CHECK_INTERVAL_MS = Math.max(
    30000,
    Number(process.env.HEALTH_CHECK_INTERVAL_MS) || 5 * 60 * 1000
);

const REQUEST_TIMEOUT_MS = 60000;

class StatusMonitor {
    constructor() {
        this.endpoints = new Map();
        this.overallStatus = 'OFFLINE';
        this.lastCheck = null;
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
            status: 'OFFLINE',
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
        if (!data || typeof data !== 'object') return false;

        const result = data.result;

        if (result && typeof result === 'object') {
            if (
                result.success === false ||
                result.error ||
                result.status === 'error'
            ) {
                return false;
            }
        }

        if (data.success === true && result) return true;

        if (
            data.success === true &&
            (data.video_url || data.download_url)
        ) {
            return true;
        }

        if (data.video || data.hd || data.sd) return true;

        if (
            data.success === true &&
            result &&
            (
                result.video_url ||
                result.video_urls ||
                result.download_url ||
                result.video ||
                result.hd ||
                result.sd ||
                result.audio_url
            )
        ) {
            return true;
        }

        if (
            data.success === true &&
            result &&
            (
                result.image_url ||
                result.response ||
                result.text ||
                result.pdf_url ||
                result.styles ||
                result.url ||
                result.online !== undefined ||
                result.ready === true
            )
        ) {
            return true;
        }

        return false;
    }

    async checkEndpoint(name, endpoint) {
        const baseURL = this.getBaseURL();
        const startedAt = Date.now();

        try {
            // Build query parameters only when configured.
            // Health endpoints can now work without testUrl.
            const query = {
                ...(endpoint.extraParams || {})
            };

            if (endpoint.testUrl) {
                query[endpoint.paramName || 'url'] = endpoint.testUrl;
            }

            const response = await axios.get(
                `${baseURL}${endpoint.path}`,
                {
                    params: query,
                    timeout: REQUEST_TIMEOUT_MS,
                    validateStatus: () => true
                }
            );

            endpoint.lastCheck = new Date();
            endpoint.responseTime = Date.now() - startedAt;

            const data = response.data;

            if (
                response.status >= 200 &&
                response.status < 300 &&
                this.isSuccessfulResponse(data)
            ) {
                endpoint.status = 'ACTIVE';
                endpoint.error = null;
                return true;
            }

            endpoint.status = 'OFFLINE';

            endpoint.error =
                data?.result?.error ||
                data?.result?.message ||
                data?.error ||
                data?.message ||
                `Endpoint returned HTTP ${response.status}`;

            return false;

        } catch (error) {
            endpoint.lastCheck = new Date();
            endpoint.responseTime = Date.now() - startedAt;
            endpoint.status = 'OFFLINE';

            endpoint.error =
                error.response?.data?.error ||
                error.response?.data?.message ||
                error.message ||
                'Request failed';

            return false;
        }
    }

    async checkAllEndpoints() {
        if (this.isChecking) return false;

        this.isChecking = true;

        try {
            const runtimeNames = [
                ...new Set(
                    [...this.endpoints.values()]
                        .flatMap(endpoint => endpoint.requiredRuntimes)
                )
            ];

            this.runtimes = await runtimeHealth.checkRuntimes(runtimeNames);

            const checks = [];

            for (const [name, endpoint] of this.endpoints) {
                checks.push((async () => {

                    // Check required runtimes.
                    const missingRuntime = endpoint.requiredRuntimes.find(
                        runtime => this.runtimes[runtime]?.status !== 'ACTIVE'
                    );

                    if (missingRuntime) {
                        endpoint.status = 'OFFLINE';

                        endpoint.error =
                            this.runtimes[missingRuntime]?.error ||
                            `${missingRuntime} unavailable`;

                        endpoint.lastCheck = new Date();

                        return false;
                    }

                    // Check required environment variables.
                    const missingConfig = endpoint.requiredConfig.find(
                        key => !String(process.env[key] || '').trim()
                    );

                    if (missingConfig) {
                        endpoint.status = 'OFFLINE';
                        endpoint.error = `Missing config: ${missingConfig}`;
                        endpoint.lastCheck = new Date();

                        return false;
                    }

                    // Configuration-only endpoints.
                    if (endpoint.configOnly) {
                        endpoint.status = 'ACTIVE';
                        endpoint.error = null;
                        endpoint.lastCheck = new Date();
                        endpoint.responseTime = 0;

                        return true;
                    }

                    // Perform actual HTTP health request.
                    return this.checkEndpoint(name, endpoint);

                })());
            }

            const results = await Promise.all(checks);

            const activeCount = results.filter(Boolean).length;
            const total = this.endpoints.size;

            if (activeCount === 0) {
                this.overallStatus = 'OFFLINE';
            } else if (activeCount < total) {
                this.overallStatus = 'PARTIAL';
            } else {
                this.overallStatus = 'ACTIVE';
            }

            this.lastCheck = new Date();

            console.log(
                `[Health] ${activeCount}/${total} active — ${this.overallStatus}`
            );

            return true;

        } catch (error) {
            this.overallStatus = 'OFFLINE';
            this.lastCheck = new Date();

            console.error('[Health] Monitor error:', error.message);

            return false;

        } finally {
            this.isChecking = false;
        }
    }

    start() {
        if (this.interval) return;

        this.checkAllEndpoints().catch(() => {});

        this.interval = setInterval(() => {
            this.checkAllEndpoints().catch(() => {});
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

        return {
            overall: this.overallStatus,
            lastCheck: this.lastCheck,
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
// DOWNLOADER
// ============================================================

statusMonitor.registerEndpoint('YouTube MP3', '/api/download/ytmp3', {
    testUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    requiredRuntimes: ['yt-dlp', 'deno', 'ffmpeg'],
    extraParams: { apikey: 'kish' }
});

statusMonitor.registerEndpoint('YouTube MP4', '/api/download/ytmp4', {
    testUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    requiredRuntimes: ['yt-dlp', 'deno', 'ffmpeg'],
    extraParams: { apikey: 'kish' }
});

statusMonitor.registerEndpoint('TikTok', '/api/download/tiktok', {
    testUrl: 'https://vt.tiktok.com/ZSGrUu6q1/',
    extraParams: { apikey: 'kish' }
});

statusMonitor.registerEndpoint('Instagram', '/api/download/instagram', {
    testUrl: 'https://www.instagram.com/reel/C9bjQfRprHK',
    requiredRuntimes: ['yt-dlp', 'python'],
    extraParams: { apikey: 'kish' }
});

statusMonitor.registerEndpoint('Facebook', '/api/download/facebook', {
    testUrl: 'https://www.facebook.com/reel/402579285704851?mibextid=rS40aB7S9Ucbxw6v',
    requiredRuntimes: ['yt-dlp', 'python'],
    extraParams: { apikey: 'kish' }
});

statusMonitor.registerEndpoint('Twitter', '/api/download/twitter', {
    testUrl: 'https://x.com/premierleague/status/2028994086254842054?s=20',
    extraParams: { apikey: 'kish' }
});

// ============================================================
// EPHOTO360
// ============================================================

statusMonitor.registerEndpoint('3D Comic', '/api/ephoto/text-effect/comic-3d', {
    testUrl: 'KISH',
    paramName: 'text',
    extraParams: { apikey: 'kish' }
});

statusMonitor.registerEndpoint('Dragon Ball', '/api/ephoto/text-effect/dragon-ball', {
    testUrl: 'KISH',
    paramName: 'text',
    extraParams: { apikey: 'kish' }
});

statusMonitor.registerEndpoint('Silver 3D', '/api/ephoto/text-effect/silver-3d', {
    testUrl: 'KISH',
    paramName: 'text',
    extraParams: { apikey: 'kish' }
});

statusMonitor.registerEndpoint('Colorful Neon', '/api/ephoto/text-effect/colorful-neon', {
    testUrl: 'KISH',
    paramName: 'text',
    extraParams: { apikey: 'kish' }
});

// ============================================================
// AI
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

statusMonitor.registerEndpoint('Kish DarkGo', '/api/ai/darkgo', {
    testUrl: 'What is the capital of France',
    paramName: 'q',
    extraParams: { apikey: 'kish' }
});

// ============================================================
// TOOLS
// ============================================================

statusMonitor.registerEndpoint('Create QR', '/api/tools/createqr', {
    testUrl: 'Kish Tech',
    paramName: 'query',
    extraParams: { apikey: 'kish' }
});

statusMonitor.registerEndpoint('Remove Bg', '/api/tools/removebg', {
    testUrl: 'https://i.imgur.com/2rB1M5k.jpeg',
    extraParams: { apikey: 'kish' }
});

statusMonitor.registerEndpoint('Image Upscaler', '/api/tools/imageupscaler', {
    testUrl: 'https://i.imgur.com/2rB1M5k.jpeg',
    extraParams: { apikey: 'kish' }
});

statusMonitor.registerEndpoint('Photo Editor', '/api/tools/photoeditor', {
    testUrl: 'https://i.imgur.com/2rB1M5k.jpeg',
    paramName: 'url',
    extraParams: {
        apikey: 'kish',
        prompt: 'enhance'
    }
});

statusMonitor.registerEndpoint('OCR', '/api/tools/ocr', {
    testUrl: 'https://i.imgur.com/2rB1M5k.jpeg',
    extraParams: { apikey: 'kish' }
});

statusMonitor.registerEndpoint('Create Pdf', '/api/tools/topdf', {
    testUrl: 'Kish Tech',
    paramName: 'query',
    extraParams: { apikey: 'kish' }
});

statusMonitor.registerEndpoint('Dns Checker', '/api/tools/dns-check', {
    testUrl: 'google.com',
    paramName: 'domain',
    extraParams: { apikey: 'kish' }
});

statusMonitor.registerEndpoint('Http Headers', '/api/tools/http-headers', {
    testUrl: 'https://api.kishtech.co.ke',
    extraParams: { apikey: 'kish' }
});

statusMonitor.registerEndpoint('Server Check', '/api/tools/server-check', {
    testUrl: 'https://api.kishtech.co.ke',
    extraParams: { apikey: 'kish' }
});

statusMonitor.registerEndpoint('Carbon', '/api/tools/carbon', {
    testUrl: 'console.log(1)',
    paramName: 'code',
    extraParams: { apikey: 'kish' }
});

statusMonitor.registerEndpoint('Fancy', '/api/tools/fancy', {
    testUrl: 'Kish Tech',
    paramName: 'text',
    extraParams: { apikey: 'kish' }
});

// ============================================================
// UPLOAD — REAL HEALTH CHECK
// ============================================================

statusMonitor.registerEndpoint(
    'Upload',
    '/api/tools/upload/health',
    {
        extraParams: {
            apikey: 'kish'
        }
    }
);

module.exports = statusMonitor;
module.exports.StatusMonitor = StatusMonitor;
