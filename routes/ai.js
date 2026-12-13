const express = require('express');
const router = express.Router();
const config = require('../config');
const axios = require('axios'); // ✅ Added for the health check
const { gpt, gpt2, gpt4, vision, darkgo } = require('../scrapers/ai');

// 1. GPT
router.get('/gpt', async (req, res) => {
    try {
        const { q } = req.query;
        if (!q) return res.status(400).json({ status: 400, success: false, creator: config.creator, error: "Query 'q' is required" });
        const result = await gpt(q);
        res.json({ status: 200, success: true, creator: config.creator, result });
    } catch (error) {
        res.status(500).json({ status: 500, success: false, creator: config.creator, error: error.message });
    }
});

// 2. GPT-2
router.get('/gpt2', async (req, res) => {
    try {
        const { q, user } = req.query;
        if (!q) return res.status(400).json({ status: 400, success: false, creator: config.creator, error: "Query 'q' is required" });
        const result = await gpt2(q, user);
        res.json({ status: 200, success: true, creator: config.creator, result });
    } catch (error) {
        res.status(500).json({ status: 500, success: false, creator: config.creator, error: error.message });
    }
});

// 3. GPT-4
router.get('/gpt4', async (req, res) => {
    try {
        const { q } = req.query;
        if (!q) return res.status(400).json({ status: 400, success: false, creator: config.creator, error: "Query 'q' is required" });
        const result = await gpt4(q);
        res.json({ status: 200, success: true, creator: config.creator, result });
    } catch (error) {
        res.status(500).json({ status: 500, success: false, creator: config.creator, error: error.message });
    }
});

// 4. Vision
router.get('/vision', async (req, res) => {
    try {
        const { url, q } = req.query;
        if (!url) return res.status(400).json({ status: 400, success: false, creator: config.creator, error: "Image URL is required" });
        const result = await vision(url, q);
        res.json({ status: 200, success: true, creator: config.creator, result });
    } catch (error) {
        res.status(500).json({ status: 500, success: false, creator: config.creator, error: error.message });
    }
});

// 5. DarkGo
router.get('/darkgo', async (req, res) => {
    try {
        const { q } = req.query;
        if (!q) return res.status(400).json({ status: 400, success: false, creator: config.creator, error: "Query 'q' is required" });
        const result = await darkgo(q);
        res.json({ status: 200, success: true, creator: config.creator, result });
    } catch (error) {
        res.status(500).json({ status: 500, success: false, creator: config.creator, error: error.message });
    }
});

// ✅ HEALTH CHECK ROUTE (Does not use Gemini generation quota)
router.get('/health', async (req, res) => {
    try {
        const apiKey = process.env.GEMINI_API_KEY;
        if (!apiKey) {
            return res.status(500).json({ status: 500, success: false, error: "GEMINI_API_KEY is not set" });
        }

        // Ping Google's free models endpoint to verify the key
        await axios.get(`https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}`, { timeout: 10000 });

        res.json({
            status: 200,
            success: true,
            result: { message: "Google API key is valid" }
        });
    } catch (error) {
        res.status(500).json({ status: 500, success: false, error: error.message });
    }
});

module.exports = router;
