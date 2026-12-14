'use strict';

const axios = require('axios');
const { execFile } = require('child_process');
const { promisify } = require('util');
const config = require('../config');
const apiKeyAuth = require('./apiKeyAuth');

const execFileAsync = promisify(execFile);

const MAX_ERROR_LENGTH = 500;

class StatusMonitor {
    constructor() {
        this.endpoints = new Map();
        this.overallStatus = 'unknown';
        this.lastCheck = null;
        this.isChecking = false;
    }

    registerEndpoint(name, path, testUrl, paramName = 'url') {
        this.endpoints.set(name, {
            type: 'api',
            path,
            testUrl,
            paramName,
            status: 'unknown',
            lastCheck: null,
            responseTime: null,
            error: null
        });
    }

    registerLocalCheck(name, checkFunction) {
        this.endpoints.set(name, {
            type: 'local',
            checkFunction,
            status: 'unknown',
            lastCheck: null,
            responseTime: null,
            error: null
        });
    }

    getBaseURL() {
        const port = process.env.PORT || config.port || 3000;
        return `http://127.0.0.1:${port}`;
    }

    async checkYouTubeRuntime() {
        const binary = '/opt/venv/bin/yt-dlp';
        const start = Date.now();
        try {
            const { stdout: ytDlpVersion } = await execFileAsync(
                binary,
                ['--version'],
                { timeout: 10000, maxBuffer: 1024 * 1024 }
            );
            const { stdout: denoVersion } = await execFileAsync(
                'deno',
                ['--version'],
                { timeout: 10000, maxBuffer: 1024 * 1024 }
            );
            const ytDlp = ytDlpVersion.trim();
            const deno = denoVersion.trim().split('\n')[0];
            if (!ytDlp || !deno) {
                throw new Error('yt-dlp or Deno returned an empty version');
            }
            return {
                success: true,
                responseTime: Date.now() - start,
                message: `yt-dlp ${ytDlp} | ${deno}`
            };
        } catch (error) {
            return {
                success: false,
                responseTime: Date.now() - start,
                error: error.message || 'YouTube runtime unavailable'
            };
        }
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
        if (data.success === true && (data.video_url || data.download_url)) return true;
        if (data.video || data.hd || data.sd) return true;
        if (data.success === true && result && result.image_url) return true;
        if (data.success === true && result && result.response) return true;

        return false;
    }

    async checkLocalEndpoint(name, endpoint) {
        const start = Date.now();
        try {
            const result = await endpoint.checkFunction();
            endpoint.lastCheck = new Date();
            endpoint.responseTime = result.responseTime ?? Date.now() - start;

            if (!result.success) {
                endpoint.status = 'offline';
                endpoint.error = result.error || 'Local check failed';
                return false;
            }
            endpoint.status = 'online';
            endpoint.error = null;
            return true;
        } catch (error) {
            endpoint.lastCheck = new Date();
            endpoint.responseTime = Date.now() - start;
            endpoint.status = 'offline';
            endpoint.error = error.message;
            console.error(`[Health] ${name} check failed:`, error.message);
            return false;
        }
    }

    async checkEndpoint(name, endpoint) {
        if (endpoint.type === 'local') {
            return this.checkLocalEndpoint(name, endpoint);
        }

        const baseURL = this.getBaseURL();
        const start = Date.now();

        try {
            const queryParam = endpoint.paramName || 'url';

            const response = await axios.get(`${baseURL}${endpoint.path}`, {
                params: { [queryParam]: endpoint.testUrl },
                headers: {
                    'X-Kish-Internal-Probe': apiKeyAuth.INTERNAL_PROBE_SECRET
                },
                timeout: 30000
            });

            const responseTime = Date.now() - start;
            const data = response.data;
            endpoint.responseTime = responseTime;
            endpoint.lastCheck = new Date();

            if (!this.isSuccessfulResponse(data)) {
                endpoint.status = 'offline';
                endpoint.error =
                    data?.result?.error ||
                    data?.result?.message ||
                    data?.error ||
                    data?.message ||
                    'Invalid response';
                return false;
            }

            endpoint.status = 'online';
            endpoint.error = null;
            return true;
        } catch (error) {
            endpoint.lastCheck = new Date();
            endpoint.responseTime = Date.now() - start;
            endpoint.status = 'offline';

            const rawError =
                error.response?.data?.error ||
                error.response?.data?.message ||
                StatusMonitor.safeStringify(error.response?.data) ||
                error.message ||
                'Connection failed';

            endpoint.error =
                typeof rawError === 'string' && rawError.length > MAX_ERROR_LENGTH
                    ? rawError.slice(0, MAX_ERROR_LENGTH) + '…'
                    : String(rawError);

            console.error(`[Health] ${name} failed:`, {
                status: error.response?.status,
                response: error.response?.data,
                message: error.message
            });

            return false;
        }
    }

    static safeStringify(value) {
        if (value === undefined || value === null) return null;
        try {
            return JSON.stringify(value);
        } catch {
            return '[unserializable]';
        }
    }

    async checkAllEndpoints() {
        if (this.isChecking) {
            console.log('[Health] Check already running; skipping.');
            return;
        }

        this.isChecking = true;
        console.log('[Health] Running endpoint checks...');

        try {
            const checks = [];
            for (const [name, endpoint] of this.endpoints) {
                checks.push(this.checkEndpoint(name, endpoint));
            }

            const results = await Promise.all(checks);
            const onlineCount = results.filter(result => result === true).length;
            const offlineCount = results.filter(result => result === false).length;
            const totalEndpoints = this.endpoints.size;

            if (totalEndpoints === 0) {
                this.overallStatus = 'down';
            } else if (offlineCount === totalEndpoints || onlineCount === 0) {
                this.overallStatus = 'degraded';
            } else if (offlineCount > 0) {
                this.overallStatus = 'degraded';
            } else {
                this.overallStatus = 'active';
            }

            this.lastCheck = new Date();
            console.log(`[Health] Complete: ${onlineCount}/${totalEndpoints} verified`);
            console.log(`[Health] Online: ${onlineCount} | Offline: ${offlineCount}`);
            console.log(`[Health] Overall status: ${this.overallStatus}`);
        } catch (error) {
            console.error('[Health] Monitor error:', error.message);
            this.overallStatus = 'degraded';
            this.lastCheck = new Date();
        } finally {
            this.isChecking = false;
        }
    }

    getStatus() {
        const endpoints = {};
        for (const [name, data] of this.endpoints) {
            endpoints[name] = {
                status: data.status,
                lastCheck: data.lastCheck,
                responseTime:
                    data.responseTime !== null ? `${data.responseTime}ms` : null,
                error: data.error
            };
        }
        return {
            overall: this.overallStatus,
            lastCheck: this.lastCheck,
            uptime: process.uptime(),
            endpoints
        };
    }

    isActive() {
        return this.overallStatus === 'active';
    }
}

// ============================================================
// INITIALIZE MONITOR
// ============================================================

const statusMonitor = new StatusMonitor();

// ============================================================
// YOUTUBE ENDPOINTS
// ============================================================

statusMonitor.registerEndpoint(
    'YouTube MP3',
    '/api/download/ytmp3',
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ'
);

statusMonitor.registerEndpoint(
    'YouTube MP4',
    '/api/download/ytmp4',
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ'
);

// ============================================================
// TOOLS ENDPOINTS (All 12)
// ============================================================

statusMonitor.registerEndpoint('Create QR', '/api/tools/createqr', 'Kish Tech', 'query');

statusMonitor.registerEndpoint(
    'Remove Bg',
    '/api/tools/removebg',
    'https://i.imgur.com/2rB1M5k.jpeg',
    'url'
);

statusMonitor.registerEndpoint(
    'Image Upscaler',
    '/api/tools/imageupscaler',
    'https://i.imgur.com/2rB1M5k.jpeg',
    'url'
);

statusMonitor.registerEndpoint(
    'Photo Editor',
    '/api/tools/photoeditor',
    'https://i.imgur.com/2rB1M5k.jpeg',
    'url'
);

statusMonitor.registerEndpoint(
    'OCR',
    '/api/tools/ocr',
    'https://i.imgur.com/2rB1M5k.jpeg',
    'url'
);

statusMonitor.registerEndpoint(
    'Create Pdf',
    '/api/tools/topdf',
    'Kish Tech',
    'query'
);

statusMonitor.registerEndpoint(
    'Dns Checker',
    '/api/tools/dns-check',
    'google.com',
    'domain'
);

statusMonitor.registerEndpoint(
    'Http Headers',
    '/api/tools/http-headers',
    'https://api.kishtech.co.ke',
    'url'
);

statusMonitor.registerEndpoint(
    'Server Check',
    '/api/tools/server-check',
    'https://api.kishtech.co.ke',
    'url'
);

statusMonitor.registerEndpoint(
    'Carbon',
    '/api/tools/carbon',
    'console.log(1)',
    'code'
);

statusMonitor.registerEndpoint(
    'Fancy',
    '/api/tools/fancy',
    'Kish Tech',
    'text'
);

// ============================================================
// DOWNLOADER ENDPOINTS
// ============================================================

statusMonitor.registerEndpoint(
    'TikTok',
    '/api/download/tiktok',
    'https://vt.tiktok.com/ZSGrUu6q1/'
);

statusMonitor.registerEndpoint(
    'Instagram',
    '/api/download/instagram',
    process.env.HEALTH_INSTAGRAM_URL ||
        'https://www.instagram.com/reel/C9bjQfRprHK'
);

statusMonitor.registerEndpoint(
    'Facebook',
    '/api/download/facebook',
    'https://www.facebook.com/reel/402579285704851?mibextid=rS40aB7S9Ucbxw6v'
);

statusMonitor.registerEndpoint(
    'Twitter',
    '/api/download/twitter',
    'https://x.com/premierleague/status/2028994086254842054?s=20'
);

// ============================================================
// EPHOTO360 ENDPOINTS
// ============================================================

statusMonitor.registerEndpoint(
    '3D Comic',
    '/api/ephoto/text-effect/comic-3d',
    'KISH',
    'text'
);

statusMonitor.registerEndpoint(
    'Dragon Ball',
    '/api/ephoto/text-effect/dragon-ball',
    'KISH',
    'text'
);

statusMonitor.registerEndpoint(
    'Silver 3D',
    '/api/ephoto/text-effect/silver-3d',
    'KISH',
    'text'
);

statusMonitor.registerEndpoint(
    'Colorful Neon',
    '/api/ephoto/text-effect/colorful-neon',
    'KISH',
    'text'
);

// ============================================================
// AI ENDPOINTS
// ============================================================

statusMonitor.registerEndpoint('Kish GPT', '/api/ai/gpt', 'Hello', 'q');
statusMonitor.registerEndpoint('Kish GPT-2', '/api/ai/gpt2', 'Hello', 'q');
statusMonitor.registerEndpoint('Kish GPT-4', '/api/ai/gpt4', 'Hello', 'q');

statusMonitor.registerEndpoint(
    'Kish Vision',
    '/api/ai/vision',
    'https://i.imgur.com/2rB1M5k.jpeg',
    'url'
);

statusMonitor.registerEndpoint(
    'Kish DarkGo',
    '/api/ai/darkgo',
    'What is the capital of France',
    'q'
);

// ============================================================
// HEALTH CHECK SCHEDULE
// ============================================================

const initialCheck = setTimeout(() => {
    statusMonitor.checkAllEndpoints();
}, 5000);

if (typeof initialCheck.unref === 'function') {
    initialCheck.unref();
}

const healthInterval = setInterval(() => {
    statusMonitor.checkAllEndpoints();
}, 30 * 60 * 1000);

if (typeof healthInterval.unref === 'function') {
    healthInterval.unref();
}

// ============================================================
// EXPORT
// ============================================================

module.exports = statusMonitor;
