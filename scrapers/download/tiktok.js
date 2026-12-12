
const axios = require('axios');

const API_URL = 'https://www.tikwm.com/api/';

async function tiktokDl(url) {
    try {
        if (!url || typeof url !== 'string') {
            throw new Error('URL parameter is required');
        }

        url = url.trim();

        let parsedUrl;

        try {
            parsedUrl = new URL(url);
        } catch {
            throw new Error('Invalid TikTok URL');
        }

        const allowedHosts = [
            'tiktok.com',
            'www.tiktok.com',
            'm.tiktok.com',
            'vm.tiktok.com',
            'vt.tiktok.com'
        ];

        if (!allowedHosts.includes(parsedUrl.hostname.toLowerCase())) {
            throw new Error('Only TikTok URLs are supported');
        }

        const params = new URLSearchParams({
            url,
            hd: '1'
        });

        const response = await axios.post(
            API_URL,
            params.toString(),
            {
                headers: {
                    'Content-Type': 'application/x-www-form-urlencoded',
                    'Accept': 'application/json',
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                    'Referer': 'https://www.tikwm.com/'
                },
                timeout: 30000,
                validateStatus: () => true
            }
        );

        // Capture provider errors without hiding the response
        if (response.status < 200 || response.status >= 300) {
            console.error('[TikTok] TikWM HTTP error:', {
                status: response.status,
                body: response.data || null
            });

            throw new Error(
                response.data?.msg ||
                response.data?.message ||
                `TikWM HTTP ${response.status}`
            );
        }

        const result = response.data;

        if (!result || result.code !== 0 || !result.data) {
            console.error('[TikTok] Invalid provider response:', result);

            throw new Error(
                result?.msg ||
                result?.message ||
                'TikWM returned an invalid response'
            );
        }

        const data = result.data;

        const videoUrl = data.hdplay || data.play;

        if (!videoUrl) {
            throw new Error('No downloadable video found');
        }

        return {
            success: true,
            video_url: videoUrl,
            download_url: videoUrl,
            audio_url: data.music || null,
            thumbnail: data.cover || data.origin_cover || null,
            title: data.title || 'TikTok Video',
            username: data.author?.unique_id || 'Unknown',
            author: data.author?.nickname || data.author?.unique_id || 'Unknown',
            duration: data.duration || 0,
            video_id: data.id || data.video_id || null,
            video_urls: {
                hd: data.hdplay || null,
                sd: data.play || null,
                watermark: data.wmplay || null
            }
        };

    } catch (error) {
        console.error('[TikTok] Extraction failed:', {
            status: error.response?.status || null,
            response: error.response?.data || null,
            message: error.message
        });

        return {
            success: false,
            error: error.message || 'TikTok download failed'
        };
    }
}

module.exports = { tiktokDl };
