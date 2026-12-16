'use strict';

const express = require('express');
const router = express.Router();
const config = require('../config');
const statusMonitor = require('../middleware/statusMonitor');
const apiKeys = require('../services/apiKeyService');
const apiKeyAuth = require('../middleware/apiKeyAuth');

const CREATOR = config.creator || 'Kish';

function respondStatus(res) {
    res.json({
        status: 200,
        success: true,
        creator: CREATOR,
        result: statusMonitor.getStatus()
    });
}

// GET / , /status , /api/status
router.get('/', (req, res) => respondStatus(res));
router.get('/status', (req, res) => respondStatus(res));

// POST /check , /status/check
router.post('/check', async (req, res) => {
    try {
        await statusMonitor.checkAllEndpoints();
        respondStatus(res);
    } catch (error) {
        res.status(500).json({
            status: 500,
            success: false,
            creator: CREATOR,
            error: error.message
        });
    }
});

router.post('/status/check', async (req, res) => {
    try {
        await statusMonitor.checkAllEndpoints();
        respondStatus(res);
    } catch (error) {
        res.status(500).json({
            status: 500,
            success: false,
            creator: CREATOR,
            error: error.message
        });
    }
});

// ============================================================
// API KEY STATUS — handles what the "Api Key Status" modal calls
// Supports GET/POST on several likely paths and query/header keys.
// ============================================================
async function handleKeyStatus(req, res) {
    try {
        const key =
            (typeof req.query.apikey === 'string' && req.query.apikey) ||
            (typeof req.query.key === 'string' && req.query.key) ||
            (typeof req.query.apiKey === 'string' && req.query.apiKey) ||
            req.get('x-api-key') ||
            (req.body && (req.body.apikey || req.body.key || req.body.apiKey));

        if (!key) {
            return res.status(400).json({
                status: 400,
                success: false,
                creator: CREATOR,
                error: 'API key is required'
            });
        }

        // Try service lookup — adapt method name if your apiKeyService differs
        let account = null;
        if (typeof apiKeys.get === 'function') {
            account = await apiKeys.get(key);
        } else if (typeof apiKeys.validate === 'function') {
            account = await apiKeys.validate(key);
        } else if (typeof apiKeys.find === 'function') {
            account = await apiKeys.find(key);
        }

        if (!account) {
            return res.status(401).json({
                status: 401,
                success: false,
                creator: CREATOR,
                error: 'Unregistered API Key Detected!'
            });
        }

        res.json({
            status: 200,
            success: true,
            creator: CREATOR,
            result: {
                valid: true,
                account
            }
        });
    } catch (error) {
        res.status(500).json({
            status: 500,
            success: false,
            creator: CREATOR,
            error: error.message
        });
    }
}

// Common path names frontends use for the key-status modal
for (const p of [
    '/apikey',
    '/api-key',
    '/key-status',
    '/apikey/status',
    '/api-key/status'
]) {
    router.get(p, handleKeyStatus);
    router.post(p, handleKeyStatus);
}

module.exports = router;
