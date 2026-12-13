
'use strict';

const { execFile } = require('child_process');
const { promisify } = require('util');
const config = require('../config');

const execFileAsync = promisify(execFile);

class StatusMonitor {
    constructor() {
        this.endpoints = new Map();
        this.overallStatus = 'unknown';
        this.lastCheck = null;
        this.isChecking = false;
    }

    // ========================================================
    // REGISTER API ENDPOINT
    // These are informational registrations only.
    // They are NEVER called by automatic health checks.
    // ========================================================

    registerEndpoint(name, path, testUrl, paramName = 'url') {
        this.endpoints.set(name, {
            type: 'api',
            path,
            testUrl,
            paramName,
            status: 'not_tested',
            lastCheck: null,
            responseTime: null,
            error: null
        });
    }

    // ========================================================
    // REGISTER LOCAL RUNTIME CHECK
    // ========================================================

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

    // ========================================================
    // BASE URL
    // ========================================================

    getBaseURL() {
        const port = process.env.PORT || config.port || 3000;
        return `http://127.0.0.1:${port}`;
    }

    // ========================================================
    // YOUTUBE RUNTIME CHECK
    // No extraction, downloading or external requests.
    // ========================================================

    async checkYouTubeRuntime() {
        const binary = '/opt/venv/bin/yt-dlp';
        const start = Date.now();

        try {
            const { stdout: ytDlpVersion } = await execFileAsync(
                binary,
                ['--version'],
                {
                    timeout: 10000,
                    maxBuffer: 1024 * 1024
                }
            );

            const { stdout: denoVersion } = await execFileAsync(
                'deno',
                ['--version'],
                {
                    timeout: 10000,
                    maxBuffer: 1024 * 1024
                }
            );

            const ytDlp = ytDlpVersion.trim();
            const deno = denoVersion.trim().split('\n')[0];

            if (!ytDlp || !deno) {
                throw new Error(
                    'yt-dlp or Deno returned an empty version'
                );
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

    // ========================================================
    // RESPONSE VALIDATION
    // Retained for compatibility with existing code.
    // Automatic monitoring does not call API endpoints.
    // ========================================================

    isSuccessfulResponse(data) {
        if (!data || typeof data !== 'object') {
            return false;
        }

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

        if (data.success === true && result) {
            return true;
        }

        if (
            data.success === true &&
            (data.video_url || data.download_url)
        ) {
            return true;
        }

        if (data.video || data.hd || data.sd) {
            return true;
        }

        if (
            data.success === true &&
            result &&
            result.image_url
        ) {
            return true;
        }

        return false;
    }

    // ========================================================
    // LOCAL CHECK EXECUTION
    // ========================================================

    async checkLocalEndpoint(name, endpoint) {
        const start = Date.now();

        try {
            const result = await endpoint.checkFunction();

            endpoint.lastCheck = new Date();

            endpoint.responseTime =
                result.responseTime ?? Date.now() - start;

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

            console.error(
                `[Health] ${name} check failed:`,
                error.message
            );

            return false;
        }
    }

    // ========================================================
    // API ENDPOINT CHECK
    // MANUAL ONLY - NEVER CALLED BY AUTOMATIC MONITORING.
    // ========================================================

    async checkEndpoint(name, endpoint) {
        // Block automatic API extraction.
        if (endpoint.type === 'api') {
            console.warn(
                `[Health] API extraction check blocked: ${name}`
            );

            return null;
        }

        return this.checkLocalEndpoint(name, endpoint);
    }

    // ========================================================
    // CHECK ALL ENDPOINTS
    // Only local runtime checks are executed.
    // ========================================================

    async checkAllEndpoints() {
        if (this.isChecking) {
            console.log(
                '[Health] Check already running; skipping.'
            );

            return;
        }

        this.isChecking = true;

        console.log(
            '[Health] Running LOCAL runtime checks only...'
        );

        try {
            const checks = [];

            for (const [name, endpoint] of this.endpoints) {

                // Critical protection:
                // Never invoke scraper/API endpoints here.
                if (endpoint.type !== 'local') {
                    continue;
                }

                checks.push(
                    this.checkLocalEndpoint(name, endpoint)
                );
            }

            const results = await Promise.all(checks);

            const onlineCount = results.filter(
                result => result === true
            ).length;

            const offlineCount = results.filter(
                result => result === false
            ).length;

            const totalEndpoints = checks.length;

            const unknownCount =
                totalEndpoints - onlineCount - offlineCount;

            if (totalEndpoints === 0) {
                this.overallStatus = 'unknown';
            } else if (offlineCount > 0) {
                this.overallStatus = 'degraded';
            } else if (onlineCount === totalEndpoints) {
                this.overallStatus = 'active';
            } else {
                this.overallStatus = 'unknown';
            }

            this.lastCheck = new Date();

            console.log(
                `[Health] Complete: ${onlineCount}/${totalEndpoints} local checks verified`
            );

            console.log(
                `[Health] Online: ${onlineCount} | ` +
                `Offline: ${offlineCount} | ` +
                `Unknown: ${unknownCount}`
            );

            console.log(
                `[Health] API extraction requests: 0`
            );

            console.log(
                `[Health] Overall status: ${this.overallStatus}`
            );

        } catch (error) {
            console.error(
                '[Health] Monitor error:',
                error.message
            );

            this.overallStatus = 'degraded';
            this.lastCheck = new Date();

        } finally {
            this.isChecking = false;
        }
    }

    // ========================================================
    // GET STATUS
    // ========================================================

    getStatus() {
        const endpoints = {};

        for (const [name, data] of this.endpoints) {
            endpoints[name] = {
                status: data.status,
                lastCheck: data.lastCheck,

                responseTime: data.responseTime !== null
                    ? `${data.responseTime}ms`
                    : null,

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

    // ========================================================
    // IS ACTIVE
    // ========================================================

    isActive() {
        return this.overallStatus === 'active';
    }
}

// ============================================================
// INITIALIZE MONITOR
// ============================================================

const statusMonitor = new StatusMonitor();

// ============================================================
// YOUTUBE RUNTIME
// One check instead of duplicate MP3/MP4 checks.
// ============================================================

statusMonitor.registerLocalCheck(
    'YouTube Runtime',
    () => statusMonitor.checkYouTubeRuntime()
);

// ============================================================
// DOWNLOADER ENDPOINTS
// Registered for dashboard visibility only.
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
// Registered only. No automatic API requests.
// ============================================================

statusMonitor.registerEndpoint(
    'Kish GPT',
    '/api/ai/gpt',
    'Hello',
    'q'
);

statusMonitor.registerEndpoint(
    'Kish GPT-2',
    '/api/ai/gpt2',
    'Hello',
    'q'
);

statusMonitor.registerEndpoint(
    'Kish GPT-4',
    '/api/ai/gpt4',
    'Hello',
    'q'
);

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
// Local runtime checks only.
// ============================================================

// Initial check after server startup.
const initialCheck = setTimeout(() => {
    statusMonitor.checkAllEndpoints();
}, 5000);

if (typeof initialCheck.unref === 'function') {
    initialCheck.unref();
}

// Repeat every five minutes.
const healthInterval = setInterval(() => {
    statusMonitor.checkAllEndpoints();
}, 5 * 60 * 1000);

if (typeof healthInterval.unref === 'function') {
    healthInterval.unref();
}

// ============================================================
// EXPORT
// ============================================================

module.exports = statusMonitor;
