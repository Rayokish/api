
const axios = require('axios');

const API_URL = 'https://api.interapi.dev/api/v1/tiktok';

// Paste your NEW regenerated InterAPI key here
const API_KEY = 'PASTE_YOUR_NEW_API_KEY_HERE';

async function tiktokDl(url) {
    if (!url) {
        throw new Error('TikTok URL is required');
    }

    if (!API_KEY || API_KEY === 'ia_live_364fd4d83cd200cbf865adb195f01f7f8b1e0262af42bba8') {
        throw new Error('InterAPI API key is missing');
    }

    let parsedUrl;

    try {
        parsedUrl = new URL(url);
    } catch {
        throw new Error('Invalid TikTok URL');
    }

    const hostname = parsedUrl.hostname.toLowerCase();

    const allowedHosts = [
        'tiktok.com',
        'www.tiktok.com',
        'vt.tiktok.com',
        'vm.tiktok.com'
    ];

    if (!allowedHosts.includes(hostname)) {
        throw new Error('Only TikTok URLs are supported');
    }

    try {
        const response = await axios.get(API_URL, {
            params: { url },
            headers: {
                'X-API-Key': API_KEY,
                Accept: 'application/json',
                'User-Agent': 'KishAPI/2.0'
            },
            timeout: 60000
        });

        const data = response.data;

        if (!data || data.status !== 'success') {
            throw new Error(
                data?.error ||
                data?.message ||
                'InterAPI extraction failed'
            );
        }

        const media = Array.isArray(data.media)
            ? data.media
            : [];

        const videos = media.filter(item =>
            item.type === 'video' && item.url
        );

        const hdVideo = videos.find(item =>
            String(item.quality).toUpperCase() === 'HD'
        );

        const sdVideo = videos.find(item =>
            String(item.quality).toUpperCase() === 'SD'
        );

        const videoUrl =
            data.video_hd_url ||
            hdVideo?.url ||
            data.video_url ||
            sdVideo?.url ||
            videos[0]?.url;

        if (!videoUrl) {
            throw new Error(
                'InterAPI returned no downloadable video URL'
            );
        }

        const selectedVideo = hdVideo || videos[0];

        return {
            success: true,
            title: data.title || data.description || 'TikTok Video',
            author: data.author || '',
            video_url: videoUrl,
            download_url:
                selectedVideo?.download_url || videoUrl,
            thumbnail: data.thumbnail || null,
            music_url: data.music_url || null,
            duration: data.duration_sec || null,
            video_urls: videos.map(item => ({
                quality: item.quality || 'Unknown',
                url: item.url,
                download_url: item.download_url || item.url
            }))
        };

    } catch (error) {
        const status = error.response?.status;
        const providerError = error.response?.data;

        console.error('[TikTok] InterAPI failed:', {
            status: status || null,
            message:
                providerError?.error ||
                providerError?.message ||
                error.message
        });

        if (status === 401) {
            throw new Error('Invalid InterAPI API key');
        }

        if (status === 402) {
            throw new Error('InterAPI credits exhausted');
        }

        if (status === 403) {
            throw new Error('TikTok access forbidden');
        }

        if (status === 404) {
            throw new Error('TikTok video not found');
        }

        if (status === 429) {
            throw new Error('InterAPI rate limit exceeded');
        }

        if (status >= 500) {
            throw new Error('InterAPI provider temporarily unavailable');
        }

        throw new Error(
            providerError?.error ||
            providerError?.message ||
            error.message ||
            'TikTok extraction failed'
        );
    }
}

module.exports = { tiktokDl };
