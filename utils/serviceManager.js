const axios = require('axios');
const NodeCache = require('node-cache');

// Shorter TTL (5 min) — downloader URLs expire fast
const responseCacheMaxKeys = Math.max(100, Number(process.env.DOWNLOADER_CACHE_MAX_KEYS) || 200);
const responseCache = new NodeCache({
    stdTTL: 300,
    checkperiod: 60,
    maxKeys: responseCacheMaxKeys,
    useClones: false
});

class ServiceManager {
    constructor() {
        this.services = new Map();
        this.stats = new Map();
    }

    registerService(platform, service) {
        if (!this.services.has(platform)) {
            this.services.set(platform, []);
            this.stats.set(platform, {
                total: 0,
                success: 0,
                failed: 0,
                avgResponseTime: 0
            });
        }

        this.services.get(platform).push({
            ...service,
            working: true,
            failCount: 0,
            lastFail: 0
        });
    }

    getWorkingServices(platform) {
        const services = this.services.get(platform) || [];
        return services
            .filter(s => s.working)
            .sort((a, b) => a.failCount - b.failCount);
    }

    markFailed(platform, serviceName) {
        const services = this.services.get(platform);
        const service = services?.find(s => s.name === serviceName);

        if (service) {
            service.failCount++;
            service.lastFail = Date.now();

            if (service.failCount >= 3) {
                service.working = false;
                console.log(`⚠️ ${platform} - ${serviceName} marked as DEAD`);

                // Clear cached responses for this platform so users don't get stale data
                try {
                    for (const key of responseCache.keys()) {
                        if (typeof key === 'string' && key.startsWith(platform)) {
                            responseCache.del(key);
                        }
                    }
                } catch (e) {
                    // ignore cache clearing errors
                }

                setTimeout(() => {
                    service.working = true;
                    service.failCount = 0;
                    console.log(`🔄 ${platform} - ${serviceName} reset for retry`);
                }, 30 * 60 * 1000);
            }
        }
    }

    markWorking(platform, serviceName) {
        const services = this.services.get(platform);
        const service = services?.find(s => s.name === serviceName);

        if (service) {
            service.working = true;
            service.failCount = 0;
        }
    }

    updateStats(platform, responseTime, success) {
        const stats = this.stats.get(platform);
        if (stats) {
            stats.total++;
            if (success) {
                stats.success++;
            } else {
                stats.failed++;
            }
            stats.avgResponseTime =
                (stats.avgResponseTime * (stats.total - 1) + responseTime) / stats.total;
        }
    }

    getStats() {
        const result = {};
        for (const [platform, stats] of this.stats) {
            result[platform] = {
                ...stats,
                health:
                    stats.total > 0
                        ? ((stats.success / stats.total) * 100).toFixed(2) + '%'
                        : '0%',
                services: this.services.get(platform).map(s => ({
                    name: s.name,
                    working: s.working,
                    failCount: s.failCount
                }))
            };
        }
        return result;
    }
}

const serviceManager = new ServiceManager();

module.exports = { serviceManager, responseCache, responseCacheMaxKeys };
