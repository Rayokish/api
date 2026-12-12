
const axios = require('axios');

const API_URL = 'https://www.tikwm.com/api/';

async function tiktokDl(url) {
    try {
        if (!url || typeof url !== 'string') {
            throw new Error('URL parameter is required');
        }

        // Validate TikTok URL
        let parsedUrl;

        try {
            parsedUrl = new URL(url.trim());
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

        // Prepare TikWM request
        const params = new URLSearchParams({
            url: url.trim(),
            hd: '1'
        });

        const response = await axios.post(
            API_URL,
            params.toString(),
            {
                headers: {
                    'Content-Type': 'application/x-www-form-urlencoded',
                    'Accept': 'application/json',
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36',
                    'Referer': 'https://www.tikwm.com/'
                },
                timeout: 30000
            }
        );

        const result = response.data;

        // Check TikWM response
        if (!result || result.code !== 0 || !result.data) {
            throw new Error(
                result?.msg ||
                result?.message ||
                'TikWM could not extract this video'
            );
        }

        const data = result.data;

        // Get video URLs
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
        const message =
            error.response?.data?.msg ||
            error.response?.data?.message ||
            error.message ||
            'TikTok download failed';

        console.error('[TikTok] Error:', message);

        return {
            success: false,
            error: message
        };
    }
}

module.exports = { tiktokDl };
