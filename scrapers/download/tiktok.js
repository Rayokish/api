'use strict';

const TikTok = require('@tobyg74/tiktok-api-dl');

const DEFAULT_VERSION = 'v1';
const REQUEST_TIMEOUT = 45000;
const MAX_CONCURRENT_EXTRACTIONS = Math.max(1, Number(process.env.TIKTOK_MAX_CONCURRENT) || 8);
let activeExtractions = 0;

const ALLOWED_HOSTS = new Set([
    'tiktok.com',
    'www.tiktok.com',
    'm.tiktok.com',
    'vm.tiktok.com',
    'vt.tiktok.com'
]);

const SUPPORTED_VERSIONS = new Set(['v1', 'v2', 'v3']);

function validateTikTokUrl(input) {
    if (!input || typeof input !== 'string') {
        throw new Error('URL parameter is required');
    }

    let parsed;

    try {
        parsed = new URL(input.trim());
    } catch {
        throw new Error('Invalid TikTok URL');
    }

    if (
        parsed.protocol !== 'https:' ||
        !ALLOWED_HOSTS.has(parsed.hostname.toLowerCase()) ||
        parsed.username ||
        parsed.password ||
        parsed.port
    ) {
        throw new Error('Only valid HTTPS TikTok URLs are supported');
    }

    return parsed.toString();
}

function firstUrl(...values) {
    for (const value of values) {
        if (typeof value === 'string' && /^https?:\/\//i.test(value)) {
            return value;
        }

        if (Array.isArray(value)) {
            const found = value.find(
                item => typeof item === 'string' &&
                /^https?:\/\//i.test(item)
            );

            if (found) return found;
        }
    }

    return null;
}

function getUsername(author) {
    if (author?.unique_id) return author.unique_id;
    if (author?.uniqueId) return author.uniqueId;

    if (author?.url) {
        const match = author.url.match(/@([^/?]+)/);
        if (match) return match[1];
    }

    return 'Unknown';
}

function normalizeResult(response) {
    if (
        !response ||
        response.status !== 'success' ||
        !response.result
    ) {
        throw new Error(
            response?.message || 'TikTok extraction returned no results'
        );
    }

    const data = response.result;

    const videoUrl = firstUrl(
        data.videoHD,
        data.video?.playAddr,
        data.video?.downloadAddr,
        data.video?.play_addr,
        data.video?.download_addr,
        data.direct,
        data.videoSD
    );

    if (!videoUrl) {
        throw new Error('No downloadable TikTok video found');
    }

    const author = data.author || {};

    const audioUrl = firstUrl(
        data.music?.playUrl,
        data.music?.playUrl?.[0],
        data.music
    );

    const thumbnail = firstUrl(
        data.video?.cover,
        data.video?.originCover,
        data.video?.dynamicCover,
        data.cover,
        data.images
    );

    const username = getUsername(author);

    // ✅ Removed "success: true" so it matches your other scrapers
    return {
        video_url: videoUrl,
        download_url: videoUrl,
        audio_url: audioUrl,
        thumbnail,
        title: data.desc || data.title || 'TikTok Video',
        username,
        author: author.nickname || author.unique_id || username,
        duration: Number(data.video?.duration || data.duration || 0),
        video_id: data.id || data.video_id || null,
        video_urls: {
            hd: firstUrl(data.videoHD) ||
                firstUrl(data.video?.playAddr) ||
                null,
            sd: firstUrl(data.videoSD) || null,
            watermark: firstUrl(data.videoWatermark) || null
        }
    };
}

async function tiktokDl(input) {
    try {
        const url = validateTikTokUrl(input);

        const version = process.env.TIKTOK_API_DL_VERSION || DEFAULT_VERSION;

        if (!SUPPORTED_VERSIONS.has(version)) {
            throw new Error(
                'Invalid TIKTOK_API_DL_VERSION. Use v1, v2 or v3.'
            );
        }

        if (activeExtractions >= MAX_CONCURRENT_EXTRACTIONS) {
            const error = new Error('TikTok extraction capacity is busy; retry shortly');
            error.statusCode = 503;
            throw error;
        }

        console.log(`[TikTok] Extraction started (${version})`);

        let timeout;

        try {
            const extraction = Promise.resolve().then(() => TikTok.Downloader(url, { version }));
            activeExtractions++;
            let released = false;
            const releaseSlot = () => {
                if (!released) { released = true; activeExtractions = Math.max(0, activeExtractions - 1); }
            };
            extraction.then(releaseSlot, releaseSlot);

            const response = await Promise.race([
                extraction,
                new Promise((_, reject) => {
                    timeout = setTimeout(() => {
                        reject(new Error('TikTok extraction timed out'));
                    }, REQUEST_TIMEOUT);
                })
            ]);

            const result = normalizeResult(response);

            console.log('[TikTok] Extraction successful');

            return result;

        } finally {
            if (timeout) clearTimeout(timeout);
        }

    } catch (error) {
        console.error('[TikTok] Extraction failed:', error.message);
        
        // ✅ THROW the error instead of returning { success: false }
        const wrapped = new Error(error.message || 'TikTok download failed');
        if (error.statusCode) wrapped.statusCode = error.statusCode;
        throw wrapped;
    }
}

module.exports = { tiktokDl };
