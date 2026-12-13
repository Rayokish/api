
const youtubedl = require('youtube-dl-exec');

const YOUTUBE_REGEX = /^[a-zA-Z0-9_-]{11}$/;

function extractVideoId(input) {
    if (typeof input !== 'string' || !input.trim()) {
        throw new Error('YouTube URL is required');
    }

    let parsed;

    try {
        const value = input.trim();

        parsed = new URL(
            /^[a-zA-Z][a-zA-Z\d+.-]*:/.test(value)
                ? value
                : `https://${value}`
        );
    } catch {
        throw new Error('Invalid YouTube URL');
    }

    const hostname = parsed.hostname.toLowerCase();

    const allowedHosts = [
        'youtube.com',
        'www.youtube.com',
        'm.youtube.com',
        'music.youtube.com',
        'youtube-nocookie.com',
        'www.youtube-nocookie.com',
        'youtu.be',
        'www.youtu.be'
    ];

    if (!allowedHosts.includes(hostname)) {
        throw new Error('Invalid YouTube domain');
    }

    let videoId = null;

    if (hostname.includes('youtu.be')) {
        videoId = parsed.pathname.split('/').filter(Boolean)[0];
    } else if (parsed.pathname === '/watch') {
        videoId = parsed.searchParams.get('v');
    } else {
        const match = parsed.pathname.match(
            /^\/(?:shorts|live|embed|v)\/([a-zA-Z0-9_-]{11})/
        );

        if (match) {
            videoId = match[1];
        }
    }

    if (!videoId || !YOUTUBE_REGEX.test(videoId)) {
        throw new Error('Invalid or unsupported YouTube URL');
    }

    return videoId;
}

async function ytDl(url, format) {
    try {
        if (!['mp3', 'mp4'].includes(format)) {
            throw new Error(
                "Invalid format. Only 'mp3' or 'mp4' are supported"
            );
        }

        const videoId = extractVideoId(url);

        const videoUrl =
            `https://www.youtube.com/watch?v=${videoId}`;

        // Direct single-stream extraction.
        const formatSelector = format === 'mp3'
            ? 'bestaudio/best'
            : 'best[ext=mp4][vcodec!=none][acodec!=none]';

        console.log(`[YouTube] Extraction started (${format})`);

        const info = await youtubedl(
            videoUrl,
            {
                dumpSingleJson: true,
                noWarnings: true,
                noPlaylist: true,
                quiet: true,
                format: formatSelector,
                socketTimeout: 20,
                retries: 2,
                extractorRetries: 2
            },
            {
                timeout: 45000,
                maxBuffer: 10 * 1024 * 1024
            }
        );

        if (!info || typeof info !== 'object') {
            throw new Error('Invalid YouTube response');
        }

        let downloadUrl = info.url;

        if (
            !downloadUrl &&
            Array.isArray(info.requested_downloads)
        ) {
            downloadUrl = info.requested_downloads[0]?.url;
        }

        if (
            !downloadUrl ||
            !/^https?:\/\//i.test(downloadUrl)
        ) {
            throw new Error(
                'Failed to extract direct YouTube media URL'
            );
        }

        console.log('[YouTube] Extraction successful');

        // Preserve the original API response structure.
        return {
            format: format,
            title: info.title || 'YouTube Media',
            download_url: downloadUrl
        };

    } catch (error) {
        console.error(
            '[YouTube] Extraction failed:',
            error.message
        );

        throw new Error(
            error.message || 'Failed to process YouTube link'
        );
    }
}

module.exports = { ytDl };
