const express = require('express');
const router = express.Router();
const config = require('../config');
// ✅ Pointing to the new folder
const { createQR, removeBg, upscaleImage } = require('../scrapers/tools');

// 1. Create QR
router.get('/createqr', async (req, res) => {
    try {
        const { query } = req.query;
        if (!query) return res.status(400).json({ status: 400, success: false, creator: config.creator, error: "query parameter is required" });

        const result = await createQR(query);
        res.json({ status: 200, success: true, creator: config.creator, result });
    } catch (error) {
        res.status(500).json({ status: 500, success: false, creator: config.creator, error: error.message });
    }
});

// 2. Remove BG
router.get('/removebg', async (req, res) => {
    try {
        const { url } = req.query;
        if (!url) return res.status(400).json({ status: 400, success: false, creator: config.creator, error: "url parameter is required" });

        const result = await removeBg(url);
        res.json({ status: 200, success: true, creator: config.creator, result });
    } catch (error) {
        res.status(500).json({ status: 500, success: false, creator: config.creator, error: error.message });
    }
});

// 3. Image Upscaler
router.get('/imageupscaler', async (req, res) => {
    try {
        const { url, model } = req.query;
        if (!url) return res.status(400).json({ status: 400, success: false, creator: config.creator, error: "url parameter is required" });

        const result = await upscaleImage(url, model);
        res.json({ status: 200, success: true, creator: config.creator, result });
    } catch (error) {
        res.status(500).json({ status: 500, success: false, creator: config.creator, error: error.message });
    }
});

// List all tools
router.get('/', (req, res) => {
    res.json({
        status: 200, success: true, creator: config.creator,
        result: {
            endpoints: [
                { name: 'Create QR', path: '/api/tools/createqr?query=' },
                { name: 'Remove BG', path: '/api/tools/removebg?url=' },
                { name: 'Image Upscaler', path: '/api/tools/imageupscaler?url=' }
            ]
        }
    });
});

module.exports = router;
