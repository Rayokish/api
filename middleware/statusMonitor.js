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
            lastSuccess: null,
            failCount: 0,
            responseTime: null,
            error: null
        });
    }

    async checkAllEndpoints() {
        console.log('🔍 Running endpoint health check...');
        
        let workingCount = 0;
        const totalEndpoints = this.endpoints.size;

        for (const [name, endpoint] of this.endpoints) {
            try {
                const start = Date.now();
                
                const response = await axios.get(`http://localhost:${config.port}${endpoint.path}?url=${encodeURIComponent(endpoint.testUrl)}`, {
                    timeout: 10000,
                    validateStatus: false
                });

                const responseTime = Date.now() - start;
                
                const isWorking = response.data && 
                                 response.data.success === true && 
                                 response.data.result && 
                                 !response.data.result.error;

                if (isWorking) {
                    endpoint.status = 'online';
                    endpoint.failCount = 0;
                    endpoint.error = null;
                    endpoint.lastSuccess = new Date();
                    workingCount++;
                } else {
                    endpoint.status = 'offline';
                    endpoint.failCount++;
                    endpoint.error = response.data?.result?.error || 'Endpoint returned error';
                }
                
                endpoint.responseTime = responseTime;
                endpoint.lastCheck = new Date();

            } catch (error) {
                endpoint.status = 'offline';
                endpoint.failCount++;
                endpoint.error = error.code || error.message;
                endpoint.lastCheck = new Date();
            }
        }

        if (workingCount === 0) {
            this.overallStatus = 'down';
        } else if (workingCount < totalEndpoints) {
            this.overallStatus = 'degraded';
        } else {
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
            endpoints: endpoints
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
    'https://twitter.com/NASA/status/123456789'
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

setInterval(() => {
    statusMonitor.checkAllEndpoints();
}, 5 * 60 * 1000);

setTimeout(() => {
    statusMonitor.checkAllEndpoints();
}, 5000);

module.exports = statusMonitor;
