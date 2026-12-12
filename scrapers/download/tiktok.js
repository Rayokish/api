
const axios = require('axios');

const API_URL = 'https://www.tikwm.com/api/';
const BASE_URL = 'https://www.tikwm.com';

const HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    'Accept': 'application/json, text/plain, */*',
    'Content-Type': 'application/x-www-form-urlencoded'
};

function mediaUrl(path) {
    if (!path) return null;
    try {
        return new URL(path, BASE_URL).href;
    } catch {
        return null;
    }
}

async function tiktokDl(url) {
    if (!url || typeof url !== 'string') {
        throw new Error('TikTok URL is required');
    }

    if (!/tiktok\.com/i.test(url)) {
        throw new Error('Invalid TikTok URL');
    }

    let response;
    let lastError;

    // Method 1: POST
    try {
        response = await axios.post(
            API_URL,
            new URLSearchParams({
                url,
                count: '12',
                cursor: '0',
                web: '1',
                hd: '1'
            }),
            {
                headers: HEADERS,
                timeout: 20000
            }
        );
    } catch (error) {
        lastError = error;

        // Method 2: GET fallback
        try {
            response = await axios.get(API_URL, {
                params: {
                    url,
                    hd: '1'
                },
                headers: {
                    'User-Agent': HEADERS['User-Agent'],
                    'Accept': HEADERS.Accept
                },
                timeout: 20000
            });
        } catch (fallbackError) {
            const status = fallbackError.response?.status;
            const body = fallbackError.response?.data;

            console.error('[TikTok] Provider request failed:', {
                status,
                message: fallbackError.message,
                response: typeof body === 'string'
                    ? body.slice(0, 300)
                    : body
            });

            throw new Error(
                status
                    ? `TikWM HTTP ${status}: Provider rejected request`
                    : `TikWM unavailable: ${fallbackError.message}`
            );
        }
    }

    const result = response.data;

    if (!result || result.code !== 0 || !result.data) {
        console.error('[TikTok] Extraction failed:', result);

        throw new Error(
            result?.msg || 'TikTok media extraction failed'
        );
    }

    const data = result.data;

    const video = data.hdplay || data.play;

    if (!video) {
        throw new Error('No downloadable video found');
    }

    return {
        success: true,
        title: data.title || 'TikTok Video',
        author: data.author?.unique_id || 'Unknown',
        video_url: mediaUrl(video),
        download_url: mediaUrl(video),
        thumbnail: mediaUrl(data.cover),
        music: mediaUrl(data.music),
        video_id: data.id || null
    };
}

module.exports = { tiktokDl };
