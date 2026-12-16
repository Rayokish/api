'use strict';

const express = require('express');
const router = express.Router();
const config = require('../config');
const statusMonitor = require('../middleware/statusMonitor');

// GET /status — returns the full status report
router.get('/', (req, res) => {
    res.json({
        status: 200,
        success: true,
        creator: config.creator || 'Kish',
        result: statusMonitor.getStatus()
    });
});

// POST /status/check — triggers an immediate check of all endpoints
router.post('/check', async (req, res) => {
    try {
        await statusMonitor.checkAllEndpoints();
        res.json({
            status: 200,
            success: true,
            creator: config.creator || 'Kish',
            result: statusMonitor.getStatus()
        });
    } catch (error) {
        res.status(500).json({
            status: 500,
            success: false,
            creator: config.creator || 'Kish',
            error: error.message
        });
    }
});

module.exports = router;
