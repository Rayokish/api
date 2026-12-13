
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

        if (match) {
            videoId = match[1];
        }
    }

    if (!videoId || !YOUTUBE_REGEX.test(videoId)) {
        throw new Error('Invalid or unsupported YouTube URL');
    }

    return videoId;
}

function getFormatSelector(format) {
    if (format === 'mp3') {
        return 'bestaudio/best';
    }

    return 'best[ext=mp4][vcodec!=none][acodec!=none]';
}

function getErrorMessage(error) {
    const details = [
        error.stderr,
        error.message
    ].filter(Boolean).join('\n');

    if (/Sign in to confirm|not a bot/i.test(details)) {
        return 'YouTube requires authentication or has restricted this server request.';
    }

    if (/All player responses are invalid/i.test(details)) {
        return 'YouTube appears to be rejecting player responses from this server IP.';
    }

    if (/Failed to extract any player response/i.test(details)) {
        return 'YouTube player response extraction failed. Check the verbose logs for player-client or network errors.';
    }

    if (/Requested format is not available/i.test(details)) {
        return 'The requested media format is unavailable for this video.';
    }

    if (/timed out|ETIMEDOUT|ESOCKETTIMEDOUT/i.test(details)) {
        return 'YouTube extraction timed out. Please retry.';
    }

    return String(details).slice(0, 700) ||
        'Failed to process YouTube link.';
}

async function ytDl(url, format) {
    try {
        if (!['mp3', 'mp4'].includes(format)) {
            throw new Error(
                "Invalid format. Only 'mp3' or 'mp4' are supported"
            );
        }

        const videoId = extractVideoId(url);
        const videoUrl = `https://www.youtube.com/watch?v=${videoId}`;

        console.log(
            `[YouTube] Extraction started (${format}) - ${videoId}`
        );

        const info = await youtubedl(
            videoUrl,
            {
                dumpSingleJson: true,
                noWarnings: false,
                noPlaylist: true,
                quiet: false,
                verbose: true,

                format: getFormatSelector(format),

                // Use Deno for YouTube JavaScript challenges.
                jsRuntimes: 'deno',

                // Use yt-dlp's current default player clients.
                extractorArgs: 'youtube:player_client=default',

                socketTimeout: 30,
                retries: 2,
                extractorRetries: 2,
                fragmentRetries: 2,
                noProgress: true
            },
            {
                timeout: EXTRACTION_TIMEOUT,
                maxBuffer: 20 * 1024 * 1024
            }
        );

        if (!info || typeof info !== 'object') {
            throw new Error('Invalid YouTube extraction response.');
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
                'YouTube did not return a valid direct media URL.'
            );
        }

        console.log(
            `[YouTube] Extraction successful (${format}) - ${videoId}`
        );

        return {
            format,
            title: info.title || 'YouTube Media',
            download_url: downloadUrl
        };

    } catch (error) {
        const details = error.stderr || error.message || '';

        console.error(`[YouTube] Extraction failed (${format})`);
        console.error('[YouTube] Message:', error.message);
        console.error('[YouTube] Details:', details);
        console.error('[YouTube] Exit code:', error.exitCode);

        throw new Error(getErrorMessage(error));
    }
}

module.exports = { ytDl };
