// routes/ephoto.js - Create new route file
const express = require('express');
const router = express.Router();
const config = require('../config');
const axios = require('axios');
const cheerio = require('cheerio');

// 1. Text Effects / Logos
router.get('/text-effect', async (req, res) => {
    const { text, style = '1' } = req.query;
    if (!text) {
        return res.status(400).json({
            status: 400,
            success: false,
            creator: config.creator,
            error: "Text parameter is required"
        });
    }
    
    try {
        // Styles: 1-glitch, 2-neon, 3-3d, 4-gold, 5-graffiti
        const result = await ephotoTextEffect(text, style);
        res.json({
            status: 200,
            success: true,
            creator: config.creator,
            result: {
                title: `Text Effect - Style ${style}`,
                image_url: result,
                text: text
            }
        });
    } catch (error) {
        res.status(500).json({
            status: 500,
            success: false,
            creator: config.creator,
            error: error.message
        });
    }
});

// 2. Birthday Frames/Cards
router.get('/birthday-card', async (req, res) => {
    const { name, age } = req.query;
    if (!name) {
        return res.status(400).json({
            status: 400,
            success: false,
            creator: config.creator,
            error: "Name parameter is required"
        });
    }
    
    try {
        const result = await ephotoBirthdayCard(name, age || '');
        res.json({
            status: 200,
            success: true,
            creator: config.creator,
            result: {
                title: `Birthday Card for ${name}`,
                image_url: result,
                name: name,
                age: age || ''
            }
        });
    } catch (error) {
        res.status(500).json({
            status: 500,
            success: false,
            creator: config.creator,
            error: error.message
        });
    }
});

// 3. Photo Frames (Add text to frame)
router.get('/photo-frame', async (req, res) => {
    const { text, style = 'love' } = req.query;
    if (!text) {
        return res.status(400).json({
            status: 400,
            success: false,
            creator: config.creator,
            error: "Text parameter is required"
        });
    }
    
    try {
        // styles: love, heart, romantic, couple, valentine
        const result = await ephotoPhotoFrame(text, style);
        res.json({
            status: 200,
            success: true,
            creator: config.creator,
            result: {
                title: `${style} Photo Frame`,
                image_url: result,
                text: text
            }
        });
    } catch (error) {
        res.status(500).json({
            status: 500,
            success: false,
            creator: config.creator,
            error: error.message
        });
    }
});

// 4. Glitch Effect
router.get('/glitch', async (req, res) => {
    const { text } = req.query;
    if (!text) {
        return res.status(400).json({
            status: 400,
            success: false,
            creator: config.creator,
            error: "Text parameter is required"
        });
    }
    
    try {
        const result = await ephotoGlitchEffect(text);
        res.json({
            status: 200,
            success: true,
            creator: config.creator,
            result: {
                title: 'Glitch Effect',
                image_url: result,
                text: text
            }
        });
    } catch (error) {
        res.status(500).json({
            status: 500,
            success: false,
            creator: config.creator,
            error: error.message
        });
    }
});

// 5. Neon Sign Effect
router.get('/neon', async (req, res) => {
    const { text, color = 'blue' } = req.query;
    if (!text) {
        return res.status(400).json({
            status: 400,
            success: false,
            creator: config.creator,
            error: "Text parameter is required"
        });
    }
    
    try {
        const result = await ephotoNeonSign(text, color);
        res.json({
            status: 200,
            success: true,
            creator: config.creator,
            result: {
                title: 'Neon Sign Effect',
                image_url: result,
                text: text,
                color: color
            }
        });
    } catch (error) {
        res.status(500).json({
            status: 500,
            success: false,
            creator: config.creator,
            error: error.message
        });
    }
});

// 6. 3D Text Effect
router.get('/3d-text', async (req, res) => {
    const { text } = req.query;
    if (!text) {
        return res.status(400).json({
            status: 400,
            success: false,
            creator: config.creator,
            error: "Text parameter is required"
        });
    }
    
    try {
        const result = await ephoto3DText(text);
        res.json({
            status: 200,
            success: true,
            creator: config.creator,
            result: {
                title: '3D Text Effect',
                image_url: result,
                text: text
            }
        });
    } catch (error) {
        res.status(500).json({
            status: 500,
            success: false,
            creator: config.creator,
            error: error.message
        });
    }
});

// 7. Facebook/Cover Photo
router.get('/cover-photo', async (req, res) => {
    const { text, style = 'facebook' } = req.query;
    if (!text) {
        return res.status(400).json({
            status: 400,
            success: false,
            creator: config.creator,
            error: "Text parameter is required"
        });
    }
    
    try {
        const result = await ephotoCoverPhoto(text, style);
        res.json({
            status: 200,
            success: true,
            creator: config.creator,
            result: {
                title: `${style} Cover Photo`,
                image_url: result,
                text: text
            }
        });
    } catch (error) {
        res.status(500).json({
            status: 500,
            success: false,
            creator: config.creator,
            error: error.message
        });
    }
});

// 8. Game Effect (PUBG, Free Fire, etc.)
router.get('/game-effect', async (req, res) => {
    const { text, game = 'pubg' } = req.query;
    if (!text) {
        return res.status(400).json({
            status: 400,
            success: false,
            creator: config.creator,
            error: "Text parameter is required"
        });
    }
    
    try {
        const result = await ephotoGameEffect(text, game);
        res.json({
            status: 200,
            success: true,
            creator: config.creator,
            result: {
                title: `${game.toUpperCase()} Text Effect`,
                image_url: result,
                text: text,
                game: game
            }
        });
    } catch (error) {
        res.status(500).json({
            status: 500,
            success: false,
            creator: config.creator,
            error: error.message
        });
    }
});

// 9. Logo Creator
router.get('/logo', async (req, res) => {
    const { text, style = 'modern' } = req.query;
    if (!text) {
        return res.status(400).json({
            status: 400,
            success: false,
            creator: config.creator,
            error: "Text parameter is required"
        });
    }
    
    try {
        const result = await ephotoLogo(text, style);
        res.json({
            status: 200,
            success: true,
            creator: config.creator,
            result: {
                title: `${style} Logo`,
                image_url: result,
                text: text
            }
        });
    } catch (error) {
        res.status(500).json({
            status: 500,
            success: false,
            creator: config.creator,
            error: error.message
        });
    }
});

// 10. Romantic Text Effect
router.get('/romantic', async (req, res) => {
    const { text, name } = req.query;
    if (!text) {
        return res.status(400).json({
            status: 400,
            success: false,
            creator: config.creator,
            error: "Text parameter is required"
        });
    }
    
    try {
        const result = await ephotoRomantic(text, name || '');
        res.json({
            status: 200,
            success: true,
            creator: config.creator,
            result: {
                title: 'Romantic Text Effect',
                image_url: result,
                text: text,
                name: name || ''
            }
        });
    } catch (error) {
        res.status(500).json({
            status: 500,
            success: false,
            creator: config.creator,
            error: error.message
        });
    }
});

module.exports = router;
