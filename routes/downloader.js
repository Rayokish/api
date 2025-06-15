const express = require('express');
const router = express.Router();
const config = require('../config');

const {
  twDl,
  fbkDl,
  ytDl,
  instaDl,
  tiktokDl
} = require('../scrapers/downloader');


router.get('/ytmp3', async (req, res) => {
    const url = req.query.url;
    if (!url) {
        return res.status(400).json({
            status: 400,
            success: false,
            creator: config.creator,
            error: "Url parameter cannot be blank"
        });
    }

    try {
        const result = await ytDl(url, 'mp3');
        res.json({
            status: 200,
            success: true,
            creator: config.creator,
            result
        });
    } catch (error) {
        res.status(500).json({
            status: 500,
            success: false,
            creator: config.creator,
            error: error.message,
        });
    }
});



router.get('/ytmp4', async (req, res) => {
    const url = req.query.url;
    if (!url) {
        return res.status(400).json({
            status: 400,
            success: false,
            creator: config.creator,
            error: "Url parameter cannot be blank"
        });
    }

    try {
        const result = await ytDl(url, 'mp4');
        res.json({
            status: 200,
            success: true,
            creator: config.creator,
            result
        });
    } catch (error) {
        res.status(500).json({
            status: 500,
            success: false,
            creator: config.creator,
            error: error.message,
        });
    }
});


router.get('/tiktok', async (req, res) => {
    const url = req.query.url;
    if (!url) {
        return res.status(400).json({
            status: 400,
            success: false,
            creator: config.creator,
            error: "Url parameter cannot be blank"
        });
    }

    try {
        const result = await tiktokDl(url);
        res.json({
            status: 200,
            success: true,
            creator: config.creator,
            result
        });
    } catch (error) {
        res.status(500).json({
            status: 500,
            success: false,
            creator: config.creator,
            error: error.message,
        });
    }
});


router.get('/instagram', async (req, res) => {
    const url = req.query.url;
    if (!url) {
        return res.status(400).json({
            status: 400,
            success: false,
            creator: config.creator,
            error: "Url parameter cannot be blank"
        });
    }

    try {
        const result = await instaDl(url);
        res.json({
            status: 200,
            success: true,
            creator: config.creator,
            result
        });
    } catch (error) {
        res.status(500).json({
            status: 500,
            success: false,
            creator: config.creator,
            error: error.message,
        });
    }
});


router.get('/facebook', async (req, res) => {
    const url = req.query.url;
    if (!url) {
        return res.status(400).json({
            status: 400,
            success: false,
            creator: config.creator,
            error: "Url parameter cannot be blank"
        });
    }

    try {
        const result = await fbkDl(url);
        res.json({
            status: 200,
            success: true,
            creator: config.creator,
            result
        });
    } catch (error) {
        res.status(500).json({
            status: 500,
            success: false,
            creator: config.creator,
            error: error.message,
        });
    }
});


router.get('/twitter', async (req, res) => {
    const url = req.query.url;
    if (!url) {
        return res.status(400).json({
            status: 400,
            success: false,
            creator: config.creator,
            error: "Url parameter cannot be blank"
        });
    }

    try {
        const result = await twDl(url);
        res.json({
            status: 200,
            success: true,
            creator: config.creator,
            result
        });
    } catch (error) {
        res.status(500).json({
            status: 500,
            success: false,
            creator: config.creator,
            error: error.message,
        });
    }
});

module.exports = router;
