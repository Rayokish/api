const express = require('express');
const router = express.Router();
const config = require('../config');
const {
    glitchEffect,
    neonEffect,
    threeDEffect,
    goldEffect,
    graffitiEffect,
    matrixEffect,
    cloudEffect,
    berryEffect
} = require('../scrapers/ephoto');

// Glitch effect
router.get('/text-effect/glitch', async (req, res) => {
    try {
        const { text } = req.query;
        
        if (!text) {
            return res.status(400).json({
                status: 400,
                success: false,
                creator: config.creator,
                error: "Text parameter is required"
            });
        }

        const imageUrl = await glitchEffect(text);

        res.json({
            status: 200,
            success: true,
            creator: config.creator,
            result: {
                effect: 'Glitch Effect',
                text: text,
                image_url: imageUrl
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

// Neon effect
router.get('/text-effect/neon', async (req, res) => {
    try {
        const { text } = req.query;
        
        if (!text) {
            return res.status(400).json({
                status: 400,
                success: false,
                creator: config.creator,
                error: "Text parameter is required"
            });
        }

        const imageUrl = await neonEffect(text);

        res.json({
            status: 200,
            success: true,
            creator: config.creator,
            result: {
                effect: 'Neon Sign',
                text: text,
                image_url: imageUrl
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

// 3D effect
router.get('/text-effect/3d', async (req, res) => {
    try {
        const { text } = req.query;
        
        if (!text) {
            return res.status(400).json({
                status: 400,
                success: false,
                creator: config.creator,
                error: "Text parameter is required"
            });
        }

        const imageUrl = await threeDEffect(text);

        res.json({
            status: 200,
            success: true,
            creator: config.creator,
            result: {
                effect: '3D Text',
                text: text,
                image_url: imageUrl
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

// Gold effect
router.get('/text-effect/gold', async (req, res) => {
    try {
        const { text } = req.query;
        
        if (!text) {
            return res.status(400).json({
                status: 400,
                success: false,
                creator: config.creator,
                error: "Text parameter is required"
            });
        }

        const imageUrl = await goldEffect(text);

        res.json({
            status: 200,
            success: true,
            creator: config.creator,
            result: {
                effect: 'Gold Text',
                text: text,
                image_url: imageUrl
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

// Graffiti effect
router.get('/text-effect/graffiti', async (req, res) => {
    try {
        const { text } = req.query;
        
        if (!text) {
            return res.status(400).json({
                status: 400,
                success: false,
                creator: config.creator,
                error: "Text parameter is required"
            });
        }

        const imageUrl = await graffitiEffect(text);

        res.json({
            status: 200,
            success: true,
            creator: config.creator,
            result: {
                effect: 'Graffiti',
                text: text,
                image_url: imageUrl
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

// Matrix effect
router.get('/text-effect/matrix', async (req, res) => {
    try {
        const { text } = req.query;
        
        if (!text) {
            return res.status(400).json({
                status: 400,
                success: false,
                creator: config.creator,
                error: "Text parameter is required"
            });
        }

        const imageUrl = await matrixEffect(text);

        res.json({
            status: 200,
            success: true,
            creator: config.creator,
            result: {
                effect: 'Matrix Style',
                text: text,
                image_url: imageUrl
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

// Cloud effect
router.get('/text-effect/cloud', async (req, res) => {
    try {
        const { text } = req.query;
        
        if (!text) {
            return res.status(400).json({
                status: 400,
                success: false,
                creator: config.creator,
                error: "Text parameter is required"
            });
        }

        const imageUrl = await cloudEffect(text);

        res.json({
            status: 200,
            success: true,
            creator: config.creator,
            result: {
                effect: 'Cloud Text',
                text: text,
                image_url: imageUrl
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

// Berry effect
router.get('/text-effect/berry', async (req, res) => {
    try {
        const { text } = req.query;
        
        if (!text) {
            return res.status(400).json({
                status: 400,
                success: false,
                creator: config.creator,
                error: "Text parameter is required"
            });
        }

        const imageUrl = await berryEffect(text);

        res.json({
            status: 200,
            success: true,
            creator: config.creator,
            result: {
                effect: 'Berry Text',
                text: text,
                image_url: imageUrl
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

// List all available effects
router.get('/text-effects', (req, res) => {
    res.json({
        status: 200,
        success: true,
        creator: config.creator,
        result: {
            effects: [
                { name: 'Glitch Effect', endpoint: '/api/ephoto/text-effect/glitch?text=' },
                { name: 'Neon Sign', endpoint: '/api/ephoto/text-effect/neon?text=' },
                { name: '3D Text', endpoint: '/api/ephoto/text-effect/3d?text=' },
                { name: 'Gold Text', endpoint: '/api/ephoto/text-effect/gold?text=' },
                { name: 'Graffiti', endpoint: '/api/ephoto/text-effect/graffiti?text=' },
                { name: 'Matrix Style', endpoint: '/api/ephoto/text-effect/matrix?text=' },
                { name: 'Cloud Text', endpoint: '/api/ephoto/text-effect/cloud?text=' },
                { name: 'Berry Text', endpoint: '/api/ephoto/text-effect/berry?text=' }
            ]
        }
    });
});

module.exports = router;
