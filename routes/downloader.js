const express = require('express');
const router = express.Router();
const config = require('../config');
const { responseCache, responseCacheMaxKeys } = require('../utils/serviceManager');

const {
  twtDl,
  fbkDl,
  ytDl,
  instaDl,
  tiktokDl
} = require('../scrapers/download');

// ✅ Small helper to wrap each route with cache + error handling
function cachedRoute(cachePrefix, handler) {
    return async (req, res) => {
        const url = req.query.url;
        if (typeof url !== 'string' || !url) {
            return res.status(400).json({
                status: 400,
                success: false,
                creator: config.creator,
                error: "Url parameter cannot be blank"
            });
        }

        if (url.length > 4096) {
            return res.status(400).json({ status: 400, success: false, creator: config.creator, error: 'Url parameter is too long' });
        }

        const cacheKey = `${cachePrefix}:${url}`;

        // 1. Cache hit → return instantly
        const cached = responseCache.get(cacheKey);
        if (cached) {
            return res.json({
                status: 200,
                success: true,
                creator: config.creator,
                cached: true,
                result: cached
            });
        }

        // 2. Cache miss → call scraper
        try {
            const result = await handler(url);
            if (!responseCache.has(cacheKey)) {
                const keys = responseCache.keys();
                if (keys.length >= responseCacheMaxKeys) responseCache.del(keys[0]);
            }
            responseCache.set(cacheKey, result);
            res.json({
                status: 200,
                success: true,
                creator: config.creator,
                result
            });
        } catch (error) {
            const status = error.statusCode === 503 ? 503 : 500;
            res.status(status).json({
                status,
                success: false,
                creator: config.creator,
                error: error.message,
            });
        }
    };
}

router.get('/ytmp3', cachedRoute('ytmp3', (url) => ytDl(url, 'mp3')));
router.get('/ytmp4', cachedRoute('ytmp4', (url) => ytDl(url, 'mp4')));
router.get('/tiktok', cachedRoute('tiktok', tiktokDl));
router.get('/instagram', cachedRoute('instagram', instaDl));
router.get('/facebook', cachedRoute('facebook', fbkDl));
router.get('/twitter', cachedRoute('twitter', twtDl));

module.exports = router;
