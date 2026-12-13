
const youtubedl = require('youtube-dl-exec');

const YOUTUBE_REGEX = /^[a-zA-Z0-9_-]{11}$/;
const EXTRACTION_TIMEOUT = 90000;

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

    if (hostname === 'youtu.be' || hostname === 'www.youtu.be') {
        videoId = parsed.pathname.split('/').filter(Boolean)[0];
    } else if (parsed.pathname === '/watch') {
        videoId = parsed.searchParams.get('v');
    } else {
        const match = parsed.pathname.match(
            /^\/(?:shorts|live|embed|v)\/([a-zA-Z0-9_-]{11})(?:\/|$)/
        );

        if (match) videoId = match[1];
    }

    if (!videoId || !YOUTUBE_REGEX.test(videoId)) {
        throw new Error('Invalid or unsupported YouTube URL');
    }

    return videoId;
}

function getFormatSelector(format) {
    return format === 'mp3'
        ? 'bestaudio/best'
        : 'best[ext=mp4][vcodec!=none][acodec!=none]';
}

function getErrorMessage(error) {
    const details = error.stderr || error.message || '';

    if (/Sign in to confirm|not a bot|bot/i.test(details)) {
        return 'YouTube blocked this request or requires authentication.';
    }

    if (/Failed to extract any player response/i.test(details)) {
        return 'YouTube player extraction failed. Check JavaScript challenge support and server IP restrictions.';
    }

    if (/Requested format is not available/i.test(details)) {
        return 'Requested media format is unavailable for this video.';
    }

    if (/timed out|ETIMEDOUT|ESOCKETTIMEDOUT/i.test(details)) {
        return 'YouTube extraction timed out. Please retry.';
    }

    return String(details).slice(0, 500) ||
        'Failed to process YouTube link';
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

        console.log(
            `[YouTube] Extraction started (${format}) - ${videoId}`
        );

        const info = await youtubedl(
            videoUrl,
            {
                dumpSingleJson: true,
                noWarnings: true,
                noPlaylist: true,
                quiet: true,

                format: getFormatSelector(format),

                // Use installed Deno runtime
                jsRuntimes: 'deno',

                socketTimeout: 30,
                retries: 3,
                extractorRetries: 3,
                fragmentRetries: 2,
                noProgress: true
            },
            {
                timeout: EXTRACTION_TIMEOUT,
                maxBuffer: 20 * 1024 * 1024
            }
        );

        if (!info || typeof info !== 'object') {
            throw new Error('Invalid YouTube extraction response');
        }

        let downloadUrl = info.url;

        if (!downloadUrl && Array.isArray(info.requested_downloads)) {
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

        console.log(
            `[YouTube] Extraction successful (${format})`
        );

        return {
            format,
            title: info.title || 'YouTube Media',
            download_url: downloadUrl
        };

    } catch (error) {
        const message = getErrorMessage(error);

        console.error(
            `[YouTube] Extraction failed (${format}):`,
            error.stderr || error.message
        );

        throw new Error(message);
    }
}

module.exports = { ytDl };
