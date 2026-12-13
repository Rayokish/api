const youtubedl = require('youtube-dl-exec');
const fs = require('fs');
const path = require('path');

const EXTRACTION_TIMEOUT = 90000;
const MAX_BUFFER = 20 * 1024 * 1024;

// ✅ Write the cookies from Render Environment to a temp file on startup
const cookiePath = path.join(__dirname, 'youtube-cookies.txt');
if (process.env.YT_COOKIES) {
    try {
        fs.writeFileSync(cookiePath, process.env.YT_COOKIES);
        console.log('✅ YouTube cookies loaded from environment.');
    } catch (e) {
        console.error('❌ Failed to write cookies file:', e.message);
    }
} else {
    console.warn('⚠️ No YT_COOKIES environment variable found. YouTube might block requests.');
}

// Serialize YouTube requests within this Node.js process.
let requestQueue = Promise.resolve();

// Temporary cooldown after HTTP 429.
let cooldownUntil = 0;
let consecutive429s = 0;

const YOUTUBE_HOSTS = new Set([
    'youtube.com',
    'www.youtube.com',
    'm.youtube.com',
    'music.youtube.com',
    'youtu.be',
    'www.youtu.be'
]);

function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

function extractVideoId(input) {
    if (!input || typeof input !== 'string') {
        throw new Error('YouTube URL is required');
    }

    let url;

    try {
        url = new URL(
            input.startsWith('http') ? input : `https://${input}`
        );
    } catch {
        throw new Error('Invalid YouTube URL');
    }

    const hostname = url.hostname.toLowerCase();

    if (!YOUTUBE_HOSTS.has(hostname)) {
        throw new Error('Only YouTube URLs are supported');
    }

    let videoId = null;

    if (hostname.includes('youtu.be')) {
        videoId = url.pathname.split('/').filter(Boolean)[0];
    } else {
        const parts = url.pathname.split('/').filter(Boolean);

        if (url.pathname === '/watch') {
            videoId = url.searchParams.get('v');
        } else if (
            ['shorts', 'embed', 'live', 'v'].includes(parts[0])
        ) {
            videoId = parts[1];
        }
    }

    if (!videoId || !/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
        throw new Error('Invalid YouTube video URL');
    }

    return videoId;
}

function getFormatSelector(format) {
    const selected = String(format || 'mp4').toLowerCase();

    if (selected === 'mp3') {
        return 'bestaudio/best';
    }

    if (selected === 'mp4') {
        return 'best[ext=mp4][vcodec!=none][acodec!=none]/best[ext=mp4]/best';
    }

    throw new Error('Unsupported format. Use mp3 or mp4');
}

function getErrorMessage(error) {
    const details = [
        error?.stderr,
        error?.message
    ].filter(Boolean).join('\n');

    const message = details.toLowerCase();

    if (
        message.includes('http error 429') ||
        message.includes('429: too many requests')
    ) {
        return 'YouTube is temporarily rate-limiting requests. Please wait before trying again';
    }

    if (
        message.includes('sign in to confirm') ||
        message.includes('not a bot') ||
        message.includes('authentication')
    ) {
        return 'YouTube requires authentication for this video';
    }

    if (
        message.includes('video unavailable') ||
        message.includes('private video')
    ) {
        return 'This YouTube video is unavailable or private';
    }

    if (
        message.includes('requested format is not available') ||
        message.includes('format is not available')
    ) {
        return 'The requested YouTube format is unavailable';
    }

    if (
        message.includes('failed to extract any player response') ||
        message.includes('all player responses are invalid')
    ) {
        return 'YouTube could not provide a valid player response. Please try again later';
    }

    if (
        message.includes('timed out') ||
        message.includes('timeout')
    ) {
        return 'YouTube extraction timed out. Please try again';
    }

    if (
        message.includes('http error 403') ||
        message.includes('403: forbidden')
    ) {
        return 'YouTube rejected the extraction request. Please try again later';
    }

    return 'YouTube extraction failed. Please try again later';
}

function is429(error) {
    const details = [
        error?.stderr,
        error?.message
    ].filter(Boolean).join('\n').toLowerCase();

    return details.includes('429') ||
        details.includes('too many requests');
}

async function performExtraction(videoId, format) {
    const videoUrl = `https://www.youtube.com/watch?v=${videoId}`;

    console.log(
        `[YouTube] Extraction started (${format}) - ${videoId}`
    );

    try {
        const info = await youtubedl(
            videoUrl,
            {
                dumpSingleJson: true,
                noPlaylist: true,
                format: getFormatSelector(format),
                
                // ✅ Tell yt-dlp to use the cookies we saved earlier
                cookies: cookiePath,

                // JavaScript challenge runtime
                jsRuntimes: 'deno',

                socketTimeout: 30,

                // Avoid repeated aggressive requests.
                retries: 1,
                extractorRetries: 1,
                fragmentRetries: 1,

                noProgress: true
            },
            {
                timeout: EXTRACTION_TIMEOUT,
                maxBuffer: MAX_BUFFER
            }
        );

        if (!info || !info.url) {
            throw new Error('yt-dlp returned no media URL');
        }

        consecutive429s = 0;

        console.log(
            `[YouTube] Extraction successful (${format}) - ${videoId}`
        );

        return {
            format,
            title: info.title || 'YouTube Media',
            download_url: info.url
        };

    } catch (error) {
        if (is429(error)) {
            consecutive429s++;

            // 60s, 120s, 240s, up to 5 minutes.
            const cooldownSeconds = Math.min(
                60 * Math.pow(2, consecutive429s - 1),
                300
            );

            cooldownUntil = Date.now() + cooldownSeconds * 1000;

            console.warn(
                `[YouTube] Rate limit detected. Cooling down for ${cooldownSeconds}s`
            );
        }

        console.error(
            `[YouTube] Extraction failed (${format}) - ${videoId}`
        );

        console.error(
            '[YouTube] Details:',
            error?.stderr || error?.message || error
        );

        throw new Error(getErrorMessage(error));
    }
}

function queueExtraction(videoId, format) {
    const task = requestQueue.then(async () => {
        const remainingCooldown = cooldownUntil - Date.now();

        if (remainingCooldown > 0) {
            console.log(
                `[YouTube] Waiting ${Math.ceil(remainingCooldown / 1000)}s before next request`
            );

            await sleep(remainingCooldown);
        }

        return performExtraction(videoId, format);
    });

    // Keep the queue usable even when an extraction fails.
    requestQueue = task.catch(() => {});

    return task;
}

async function ytDl(url, format = 'mp4') {
    const videoId = extractVideoId(url);
    const selectedFormat = String(format).toLowerCase();

    // Validate format before adding work to the queue.
    getFormatSelector(selectedFormat);

    return queueExtraction(videoId, selectedFormat);
}

module.exports = {
    ytDl
};
