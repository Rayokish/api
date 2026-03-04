const axios = require('axios');
const config = require('../config');

class StatusMonitor {
    constructor() {
        this.endpoints = new Map();
        this.overallStatus = 'active';
        this.lastCheck = null;
    }

    registerEndpoint(name, path, testUrl) {
        this.endpoints.set(name, {
            path,
            testUrl,
            status: 'unknown',
            lastCheck: null,
            responseTime: null,
            error: null
        });
    }

    async checkEndpoint(name, endpoint) {
        const baseURL = `http://127.0.0.1:${config.port}`;

        try {
            const start = Date.now();

            const response = await axios.get(
                `${baseURL}${endpoint.path}?url=${encodeURIComponent(endpoint.testUrl)}`,
                {
                    timeout: 5000,
                    validateStatus: false
                }
            );

            const responseTime = Date.now() - start;
            const data = response.data;

            let isWorking = false;

            if (data) {

                // Standard API structure
                if (data.success === true && data.result && !data.result.error) {
                    isWorking = true;
                }

                // Direct scraper structure (TikTok etc)
                if (data.success === true && data.video_url) {
                    isWorking = true;
                }

                // Some scrapers return links directly
                if (data.video || data.hd || data.sd) {
                    isWorking = true;
                }
            }

            endpoint.status = isWorking ? 'online' : 'offline';

            if (!isWorking) {
                endpoint.error =
                    data?.result?.error ||
                    data?.error ||
                    'Invalid response format';
            } else {
                endpoint.error = null;
            }

            endpoint.responseTime = responseTime;
            endpoint.lastCheck = new Date();

            return isWorking;

        } catch (error) {

            endpoint.status = 'offline';
            endpoint.error = error.code || error.message;
            endpoint.lastCheck = new Date();
            endpoint.responseTime = null;

            return false;
        }
    }

    async checkAllEndpoints() {

        console.log('🔍 Running endpoint health check...');

        const checks = [];

        for (const [name, endpoint] of this.endpoints) {
            checks.push(this.checkEndpoint(name, endpoint));
        }

        const results = await Promise.all(checks);

        const workingCount = results.filter(Boolean).length;
        const totalEndpoints = this.endpoints.size;

        if (workingCount === 0) {
            this.overallStatus = 'down';
        } 
        else if (workingCount < totalEndpoints) {
            this.overallStatus = 'degraded';
        } 
        else {
            this.overallStatus = 'active';
        }

        this.lastCheck = new Date();

        console.log(`✅ Health check complete: ${workingCount}/${totalEndpoints} endpoints working`);
        console.log(`📊 Overall Status: ${this.overallStatus}`);
    }

    getStatus() {
        const endpoints = {};

        for (const [name, data] of this.endpoints) {
            endpoints[name] = {
                status: data.status,
                lastCheck: data.lastCheck,
                responseTime: data.responseTime ? `${data.responseTime}ms` : null,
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
    'https://www.tiktok.com/@charlidamelio/video/6808745830991154437'
);

statusMonitor.registerEndpoint(
    'Instagram',
    '/api/download/instagram',
    'https://www.instagram.com/p/CGQ0Y1hgwGx/'
);

statusMonitor.registerEndpoint(
    'Facebook',
    '/api/download/facebook',
    'https://www.facebook.com/watch/?v=1011741882036945'
);

statusMonitor.registerEndpoint(
    'Twitter',
    '/api/download/twitter',
    'https://x.com/premierleague/status/2028994086254842054?s=20'
);

statusMonitor.registerEndpoint(
    'AI Chat',
    '/api/ai/chat',
    'Hello'
);

statusMonitor.registerEndpoint(
    'AI Image',
    '/api/ai/image',
    'cat'
);

statusMonitor.registerEndpoint(
    'AI TTS',
    '/api/ai/tts',
    'Hello world'
);

setInterval(() => {
    statusMonitor.checkAllEndpoints();
}, 5 * 60 * 1000);

setTimeout(() => {
    statusMonitor.checkAllEndpoints();
}, 5000);

module.exports = statusMonitor;
