
const axios = require('axios');

const VEVIOZ_BASE = 'https://api.vevioz.com';

function extractVideoId(input) {
    if (typeof input !== 'string' || !input.trim()) {
        throw new Error('YouTube URL is required');
    }

    let parsed;

    try {
        parsed = new URL(
            input.startsWith('http') ? input : `https://${input}`
        );
    } catch {
        throw new Error('Invalid YouTube URL');
    }

    const host = parsed.hostname.toLowerCase();
    let videoId = null;

    if (host === 'youtu.be') {
        videoId = parsed.pathname.split('/').filter(Boolean)[0];
    } else if (
        host === 'youtube.com' ||
        host === 'www.youtube.com' ||
        host === 'm.youtube.com' ||
        host === 'music.youtube.com' ||
        host === 'youtube-nocookie.com' ||
        host === 'www.youtube-nocookie.com'
    ) {
        videoId =
            parsed.searchParams.get('v') ||
            parsed.pathname.match(
                /^\/(?:shorts|live|embed|v)\/([a-zA-Z0-9_-]{11})/
            )?.[1];
    }

    if (!videoId || !/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
        throw new Error('Invalid YouTube URL');
    }

    return videoId;
}

async function ytDl(url, format = 'mp3') {
    try {
        format = String(format).toLowerCase();

        if (!['mp3', 'mp4'].includes(format)) {
            throw new Error(
                "Invalid format. Only 'mp3' or 'mp4' are supported"
            );
        }

        const videoId = extractVideoId(url);

        const downloadPage = new URL(
            `/${videoId}`,
            VEVIOZ_BASE
        );

        downloadPage.searchParams.set('mode', 'single');
        downloadPage.searchParams.set('format', format);

        // Confirm Vevioz service is reachable.
        await axios.get(`${VEVIOZ_BASE}/api/v1/status`, {
            timeout: 15000,
            headers: {
                'User-Agent': 'Kish-API/2.0',
                'Accept': 'application/json'
            }
        });

        return {
            success: true,
            format,
            video_id: videoId,
            title: 'YouTube Video',
            download_url: downloadPage.toString(),
            download_type: 'vevioz_page'
        };

    } catch (error) {
        return {
            success: false,
            message:
                error.response?.data?.message ||
                error.message ||
                'Failed to process YouTube URL'
        };
    }
}

module.exports = { ytDl };
