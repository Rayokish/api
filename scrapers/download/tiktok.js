
const axios = require('axios');

const API_URL = 'https://tdownv4.sl-bjs.workers.dev/';

const USER_AGENT =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36';

function validateTikTokUrl(url) {
    try {
        const parsed = new URL(url);

        const allowedHosts = [
            'tiktok.com',
            'www.tiktok.com',
            'vm.tiktok.com',
            'vt.tiktok.com'
        ];

        if (
            !['http:', 'https:'].includes(parsed.protocol) ||
            !allowedHosts.includes(parsed.hostname.toLowerCase())
        ) {
            return false;
        }

        return true;
    } catch {
        return false;
    }
}

async function tiktokDl(url) {
    if (!url) {
        throw new Error('URL parameter is required');
    }

    if (!validateTikTokUrl(url)) {
        throw new Error('Invalid TikTok URL');
    }

    try {
        const response = await axios.get(API_URL, {
            params: {
                down: url
            },
            timeout: 45000,
            headers: {
                'User-Agent': USER_AGENT,
                'Accept': 'application/json'
            },
            maxRedirects: 5
        });

        const payload = response.data;

        if (!payload || typeof payload !== 'object') {
            throw new Error('Invalid response from TikTok provider');
        }

        if (payload.success === false || payload.error) {
            throw new Error(
                payload.error || 'TikTok provider could not process this video'
            );
        }

        const data = payload.data || payload.result || payload;

        const videoUrl =
            data.download_url ||
            data.video_url ||
            data.play ||
            data.url ||
            data.video?.url;

        if (
            !videoUrl ||
            typeof videoUrl !== 'string' ||
            !/^https?:\/\//i.test(videoUrl)
        ) {
            throw new Error('Provider returned no valid download URL');
        }

        const videoUrls = [
            ...new Set([
                videoUrl,
                ...(Array.isArray(data.video_urls) ? data.video_urls : [])
            ].filter(item => typeof item === 'string' && /^https?:\/\//i.test(item)))
        ];

        return {
            success: true,
            title: data.title || data.desc || 'TikTok Video',
            author:
                data.author?.username ||
                data.author?.nickname ||
                data.author ||
                'Unknown',
            video_url: videoUrl,
            download_url: videoUrl,
            thumbnail:
                data.cover ||
                data.thumbnail ||
                data.origin_cover ||
                data.author?.avatar ||
                null,
            video_urls: videoUrls
        };

    } catch (error) {
        const message =
            error.response?.data?.error ||
            error.response?.data?.message ||
            error.message;

        console.error('[TikTok] Download failed:', message);

        throw new Error(
            error.response?.status
                ? `TikTok provider HTTP ${error.response.status}`
                : message
        );
    }
}

module.exports = { tiktokDl };
