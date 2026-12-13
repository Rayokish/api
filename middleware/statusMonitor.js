
const axios = require('axios');
const config = require('../config');

class StatusMonitor {
    constructor() {
        this.endpoints = new Map();
        this.overallStatus = 'unknown';
        this.lastCheck = null;
        this.isChecking = false;
    }

    registerEndpoint(name, path, testUrl, paramName = 'url') {
        this.endpoints.set(name, {
            path,
            testUrl,
            paramName,
            status: 'unknown',
            lastCheck: null,
            responseTime: null,
            error: null
        });
    }

    getBaseURL() {
        // Render supplies PORT dynamically.
        const port = process.env.PORT || config.port || 3000;
        return `http://127.0.0.1:${port}`;
    }

    isSuccessfulResponse(data) {
        if (!data || typeof data !== 'object') {
            return false;
        }

        const result = data.result;

        // Reject nested extraction failures.
        if (result && typeof result === 'object') {
            if (
                result.success === false ||
                result.error ||
                result.status === 'error'
            ) {
                return false;
            }
        }

        // Standard API response.
        if (data.success === true && result) {
            return true;
        }

        // Direct video response.
        if (
            data.success === true &&
            (data.video_url || data.download_url)
        ) {
            return true;
        }

        // Direct scraper response.
        if (data.video || data.hd || data.sd) {
            return true;
        }

        // Ephoto response.
        if (
            data.success === true &&
            result &&
            result.image_url
        ) {
            return true;
        }

        return false;
    }

    async checkEndpoint(name, endpoint) {
        const baseURL = this.getBaseURL();

        try {
            const start = Date.now();

            const queryParam = endpoint.paramName || 'url';

            const response = await axios.get(
                `${baseURL}${endpoint.path}`,
                {
                    params: {
                        [queryParam]: endpoint.testUrl
                    },
                    timeout: 30000,
                    validateStatus: () => true
                }
            );

            const responseTime = Date.now() - start;
            const data = response.data;

            endpoint.responseTime = responseTime;
            endpoint.lastCheck = new Date();

            // The local API route itself returned an HTTP error.
            if (response.status < 200 || response.status >= 300) {
                endpoint.status = 'offline';
                endpoint.error =
                    data?.result?.error ||
                    data?.error ||
                    `HTTP ${response.status}`;

                return false;
            }

            // The route responded, but extraction was unsuccessful.
            // This may be caused by an unavailable/private test video,
            // provider restrictions, rate limits, or temporary failures.
            if (!this.isSuccessfulResponse(data)) {
                endpoint.status = 'unknown';
                endpoint.error =
                    data?.result?.error ||
                    data?.result?.message ||
                    data?.error ||
                    data?.message ||
                    'Extraction could not be verified';

                return null;
            }

            endpoint.status = 'online';
            endpoint.error = null;

            return true;

        } catch (error) {
            endpoint.lastCheck = new Date();
            endpoint.responseTime = null;

            endpoint.status = 'offline';
            endpoint.error =
                error.code ||
                error.message ||
                'Connection failed';

            return false;
        }
    }

    async checkAllEndpoints() {
        if (this.isChecking) {
            console.log('⏳ Health check already running; skipping.');
            return;
        }

        this.isChecking = true;

        console.log('🔍 Running endpoint health check...');

        try {
            const checks = [];

            for (const [name, endpoint] of this.endpoints) {
                checks.push(this.checkEndpoint(name, endpoint));
            }

            const results = await Promise.all(checks);

            const onlineCount = results.filter(
                result => result === true
            ).length;

            const offlineCount = results.filter(
                result => result === false
            ).length;

            const unknownCount = results.filter(
                result => result === null
            ).length;

            const totalEndpoints = this.endpoints.size;

            if (totalEndpoints === 0) {
                this.overallStatus = 'down';
            } else if (
                offlineCount === totalEndpoints ||
                onlineCount === 0
            ) {
                this.overallStatus = 'degraded';
            } else if (offlineCount > 0) {
                this.overallStatus = 'degraded';
            } else {
                // No confirmed endpoint failures.
                // Unknown means extraction could not be verified,
                // not necessarily that the API route is unavailable.
                this.overallStatus = 'active';
            }

            this.lastCheck = new Date();

            console.log(
                `✅ Health check complete: ${onlineCount}/${totalEndpoints} endpoints verified`
            );

            console.log(
                `📊 Online: ${onlineCount} | Offline: ${offlineCount} | Unknown: ${unknownCount}`
            );

            console.log(
                `📊 Overall Status: ${this.overallStatus}`
            );

        } catch (error) {
            console.error(
                'Health monitor error:',
                error.message
            );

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

    isActive() {
        return this.overallStatus === 'active';
    }
}

const statusMonitor = new StatusMonitor();

// ============================================================
// DOWNLOADER ENDPOINTS (6)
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
// EPHOTO360 ENDPOINTS (5)
// ============================================================

statusMonitor.registerEndpoint(
    'Deadpool',
    '/api/ephoto/text-effect/deadpool',
    'KISH',
    'text'
);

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
// HEALTH CHECK SCHEDULE
// ============================================================

setTimeout(() => {
    statusMonitor.checkAllEndpoints();
}, 5000);

setInterval(() => {
    statusMonitor.checkAllEndpoints();
}, 5 * 60 * 1000);

module.exports = statusMonitor;
