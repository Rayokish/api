const express = require('express');
const router = express.Router();
const config = require('../config');

// ✅ Import the individual scrapers
const { deadpoolEffect } = require('../scrapers/deadpool');
const { comic3dEffect } = require('../scrapers/comic3d');
const { dragonballEffect } = require('../scrapers/dragonball');
const { silver3dEffect } = require('../scrapers/silver3d');
const { colorfulNeonEffect } = require('../scrapers/colorfulneon');

// ============================================================
// ROUTES
// ============================================================

// 1. Comic 3D (The one you are testing right now)
router.get('/text-effect/comic-3d', async (req, res) => {
    try {
        const { text } = req.query;
        if (!text) return res.status(400).json({ status: 400, success: false, creator: config.creator, error: "Text parameter is required" });
        
        const imageUrl = await comic3dEffect(text);
        res.json({ status: 200, success: true, creator: config.creator, result: { effect: '3D Comic Style', text, image_url: imageUrl } });
    } catch (error) {
        res.status(500).json({ status: 500, success: false, creator: config.creator, error: error.message });
    }
});

// 2. Deadpool
router.get('/text-effect/deadpool', async (req, res) => {
    try {
        const { text } = req.query;
        if (!text) return res.status(400).json({ status: 400, success: false, creator: config.creator, error: "Text parameter is required" });
        
        const imageUrl = await deadpoolEffect(text);
        res.json({ status: 200, success: true, creator: config.creator, result: { effect: 'Deadpool Logo', text, image_url: imageUrl } });
    } catch (error) {
        res.status(500).json({ status: 500, success: false, creator: config.creator, error: error.message });
    }
});

// 3. Dragon Ball
router.get('/text-effect/dragon-ball', async (req, res) => {
    try {
        const { text } = req.query;
        if (!text) return res.status(400).json({ status: 400, success: false, creator: config.creator, error: "Text parameter is required" });
        
        const imageUrl = await dragonballEffect(text);
        res.json({ status: 200, success: true, creator: config.creator, result: { effect: 'Dragon Ball Style', text, image_url: imageUrl } });
    } catch (error) {
        res.status(500).json({ status: 500, success: false, creator: config.creator, error: error.message });
    }
});

// 4. Silver 3D
router.get('/text-effect/silver-3d', async (req, res) => {
    try {
        const { text } = req.query;
        if (!text) return res.status(400).json({ status: 400, success: false, creator: config.creator, error: "Text parameter is required" });
        
        const imageUrl = await silver3dEffect(text);
        res.json({ status: 200, success: true, creator: config.creator, result: { effect: 'Glossy Silver 3D', text, image_url: imageUrl } });
    } catch (error) {
        res.status(500).json({ status: 500, success: false, creator: config.creator, error: error.message });
    }
});

// 5. Colorful Neon
router.get('/text-effect/colorful-neon', async (req, res) => {
    try {
        const { text } = req.query;
        if (!text) return res.status(400).json({ status: 400, success: false, creator: config.creator, error: "Text parameter is required" });
        
        const imageUrl = await colorfulNeonEffect(text);
        res.json({ status: 200, success: true, creator: config.creator, result: { effect: 'Colorful Neon Light', text, image_url: imageUrl } });
    } catch (error) {
        res.status(500).json({ status: 500, success: false, creator: config.creator, error: error.message });
    }
});

// List all effects
router.get('/text-effects', (req, res) => {
    res.json({
        status: 200,
        success: true,
        creator: config.creator,
        result: {
            effects: [
                { name: 'Deadpool Logo', endpoint: '/api/ephoto/text-effect/deadpool?text=' },
                { name: '3D Comic Style', endpoint: '/api/ephoto/text-effect/comic-3d?text=' },
                { name: 'Dragon Ball Style', endpoint: '/api/ephoto/text-effect/dragon-ball?text=' },
                { name: 'Glossy Silver 3D', endpoint: '/api/ephoto/text-effect/silver-3d?text=' },
                { name: 'Colorful Neon', endpoint: '/api/ephoto/text-effect/colorful-neon?text=' }
            ]
        }
    });
});

// ✅ THIS IS THE LINE THAT MAKES THE ROUTES WORK
module.exports = router;
