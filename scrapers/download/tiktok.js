
const axios = require('axios');

const API_URL = 'https://tdownv4.sl-bjs.workers.dev/';

async function tiktokDl(url) {
    if (!url) {
        throw new Error('URL parameter is required');
    }

    let parsed;

    try {
        parsed = new URL(url);
    } catch {
        throw new Error('Invalid TikTok URL');
    }

    if (
        !['http:', 'https:'].includes(parsed.protocol) ||
        !/(^|\.)tiktok\.com$/i.test(parsed.hostname)
    ) {
        throw new Error('Invalid TikTok URL');
    }

    try {
        const response = await axios.get(API_URL, {
            params: { down: url },
            timeout: 60000,
            headers: {
                Accept: 'application/json',
                'User-Agent': 'Mozilla/5.0'
            },
            validateStatus: () => true
        });

        if (response.status !== 200) {
            const body = typeof response.data === 'string'
                ? response.data.slice(0, 1000)
                : JSON.stringify(response.data).slice(0, 1000);

            console.error('[TikTok] Provider response:', {
                status: response.status,
                body
            });

            throw new Error(`TikTok provider HTTP ${response.status}`);
        }

        const result = response.data;

        if (!result || typeof result !== 'object') {
            throw new Error('Invalid provider response');
        }

        if (result.success === false || result.error) {
            throw new Error(
                result.error || result.message || 'Video extraction failed'
            );
        }

        const data = result.data || result.result || result;

        const videoUrl =
            data.video_url ||
            data.download_url ||
            data.play ||
            data.url ||
            data.video?.url;

        if (!videoUrl || !/^https?:\/\//i.test(videoUrl)) {
            console.error('[TikTok] Unexpected response:', JSON.stringify(result).slice(0, 1500));
            throw new Error('No downloadable video found in provider response');
        }

        const author = data.author;

        return {
            success: true,
            title: data.title || data.desc || 'TikTok Video',
            author:
                author?.username ||
                author?.nickname ||
                (typeof author === 'string' ? author : 'Unknown'),
            video_url: videoUrl,
            download_url: videoUrl,
            thumbnail:
                data.thumbnail ||
                data.cover ||
                data.origin_cover ||
                null,
            video_urls: [videoUrl]
        };

    } catch (error) {
        console.error('[TikTok] Extraction failed:', error.message);
        throw new Error(error.message || 'TikTok download failed');
    }
}

module.exports = { tiktokDl };
