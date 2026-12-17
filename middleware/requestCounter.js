
'use strict';

const runtimeStats = require('../services/runtimeStats');
const apiKeyAuth = require('./apiKeyAuth');

const EXCLUDED_PATHS = new Set([
    '/',
    '/docs',
    '/status',
    '/runtime',
    '/endpoint-status',
    '/health',
    '/health/live',
    '/health/ready',
    '/checkapikey'
]);

const COUNTED_METHODS = new Set([
    'GET',
    'POST',
    'PUT',
    'PATCH',
    'DELETE'
]);

const COUNTED_PREFIX = '/api';

const COUNTED_REQUEST = Symbol('kishApiRequestCounted');

module.exports = function requestCounter(req, res, next) {
    try {
        const path = `${req.baseUrl || ''}${req.path || ''}`.replace(/\/+$/, '') || '/';

        // Never count dashboard pages or monitoring endpoints.
        if (EXCLUDED_PATHS.has(path)) {
            return next();
        }

        // Only count actual API endpoints.
        if (
            path !== COUNTED_PREFIX &&
            !path.startsWith(`${COUNTED_PREFIX}/`)
        ) {
            return next();
        }

        // Ignore browser preflight requests.
        if (!COUNTED_METHODS.has(req.method)) {
            return next();
        }

        // Ignore internal monitoring probes.
        if (
            typeof apiKeyAuth.isInternalProbe === 'function' &&
            apiKeyAuth.isInternalProbe(req)
        ) {
            return next();
        }

        // Prevent accidental double counting.
        if (req[COUNTED_REQUEST]) {
            return next();
        }

        req[COUNTED_REQUEST] = true;

        runtimeStats.increment();

    } catch (error) {
        console.error('[RequestCounter] Error:', error.message);
    }

    next();
};

module.exports.EXCLUDED_PATHS = EXCLUDED_PATHS;
