
const youtubedl = require('youtube-dl-exec');
const fs = require('fs');
const os = require('os');
const path = require('path');

const EXTRACTION_TIMEOUT = 120000;
const MAX_BUFFER = 30 * 1024 * 1024;

// ============================================================
// CONFIGURATION
// ============================================================

const COOKIE_PATH = path.join(
    os.tmpdir(),
    `youtube-cookies-${process.pid}.txt`
);

const YOUTUBE_HOSTS = new Set([
    'youtube.com',
    'www.youtube.com',
    'm.youtube.com',
    'music.youtube.com',
    'youtu.be',
    'www.youtu.be'
]);

// ============================================================
// COOKIE INITIALIZATION
// ============================================================

let cookiesAvailable = false;

function initializeCookies() {
    const rawCookies = process.env.YT_COOKIES;

    if (!rawCookies || !rawCookies.trim()) {
        console.warn('[YouTube] Authentication cookies unavailable');
        return false;
    }

    try {
        const cookies = rawCookies
            .replace(/\\n/g, '\n')
            .replace(/\r\n/g, '\n')
            .trim();

        if (!cookies.includes('# Netscape HTTP Cookie File')) {
            throw new Error('Invalid Netscape cookie file format');
        }

        fs.writeFileSync(
            COOKIE_PATH,
            cookies + '\n',
            {
                encoding: 'utf8',
                mode: 0o600,
                flag: 'w'
            }
        );

        if (!fs.existsSync(COOKIE_PATH)) {
            throw new Error('Cookie file was not created');
        }

        if (fs.statSync(COOKIE_PATH).size === 0) {
            throw new Error('Cookie file is empty');
        }

        cookiesAvailable = true;

        console.log('[YouTube] Authentication cookies loaded');

        return true;

    } catch (error) {
        cookiesAvailable = false;

        console.error(
            '[YouTube] Cookie initialization failed:',
            error.message
        );

        return false;
    }
}

initializeCookies();

// ============================================================
// REQUEST QUEUE AND RATE LIMITING
// ============================================================

let requestQueue = Promise.resolve();

let cooldownUntil = 0;
let consecutive429s = 0;

function getCooldownRemaining() {
    return Math.max(0, cooldownUntil - Date.now());
}

function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

// ============================================================
// URL VALIDATION
// ============================================================

function extractVideoId(input) {
    if (!input || typeof input !== 'string') {
        throw new Error('YouTube URL is required');
    }

    let url;

    try {
        url = new URL(
            input.startsWith('http')
                ? input
                : `https://${input}`
        );
    } catch {
        throw new Error('Invalid YouTube URL');
    }

    const hostname = url.hostname.toLowerCase();

    if (!YOUTUBE_HOSTS.has(hostname)) {
        throw new Error('Only YouTube URLs are supported');
    }

    const parts = url.pathname.split('/').filter(Boolean);

    let videoId = null;

    if (hostname.includes('youtu.be')) {
        videoId = parts[0];
    } else if (url.pathname === '/watch') {
        videoId = url.searchParams.get('v');
    } else if (
        ['shorts', 'embed', 'live', 'v'].includes(parts[0])
    ) {
        videoId = parts[1];
    }

    if (!videoId || !/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
        throw new Error('Invalid YouTube video URL');
    }

    return videoId;
}

// ============================================================
// FORMAT SELECTOR
// ============================================================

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

// ============================================================
// ERROR HANDLING
// ============================================================

function getErrorDetails(error) {
    return [
        error?.stderr,
        error?.message
    ].filter(Boolean).join('\n');
}

function is429(error) {
    const message = getErrorDetails(error).toLowerCase();

    return message.includes('429') ||
        message.includes('too many requests');
}

function getErrorMessage(error) {
    const message = getErrorDetails(error).toLowerCase();

    if (is429(error)) {
        return 'YouTube is rate-limiting this server. Please try again later';
    }

    if (
        message.includes('sign in to confirm') ||
        message.includes('not a bot') ||
        message.includes('authentication') ||
        message.includes('login required')
    ) {
        return 'YouTube requires valid authentication cookies';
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
        return 'YouTube player extraction failed. Check yt-dlp and EJS versions';
    }

    if (
        message.includes('timed out') ||
        message.includes('timeout')
    ) {
        return 'YouTube extraction timed out';
    }

    if (
        message.includes('403') ||
        message.includes('forbidden')
    ) {
        return 'YouTube rejected the request. Check authentication and server rate limits';
    }

    return 'YouTube extraction failed. Please try again later';
}

// ============================================================
// YOUTUBE EXTRACTION
// ============================================================

async function performExtraction(videoId, format) {
    const videoUrl =
        `https://www.youtube.com/watch?v=${videoId}`;

    console.log(
        `[YouTube] Extraction started (${format}) - ${videoId}`
    );

    try {
        const options = {
            dumpSingleJson: true,
            noPlaylist: true,

            format: getFormatSelector(format),

            // JavaScript challenge runtime
            jsRuntimes: 'deno',

            // Network configuration
            socketTimeout: 30,

            // Conservative retries
            retries: 1,
            extractorRetries: 1,
            fragmentRetries: 1,

            noProgress: true,
            noWarnings: true,

            noCheckCertificates: false
        };

        // Only pass cookies when the file was successfully created.
        if (
            cookiesAvailable &&
            fs.existsSync(COOKIE_PATH)
        ) {
            options.cookies = COOKIE_PATH;
        }

        const info = await youtubedl(
            videoUrl,
            options,
            {
                timeout: EXTRACTION_TIMEOUT,
                maxBuffer: MAX_BUFFER
            }
        );

        if (!info || !info.url) {
            throw new Error('yt-dlp returned no media URL');
        }

        consecutive429s = 0;
        cooldownUntil = 0;

        console.log(
            `[YouTube] Extraction successful (${format}) - ${videoId}`
        );

        return {
            success: true,
            format,
            title: info.title || 'YouTube Media',
            video_id: videoId,
            download_url: info.url,
            extension: info.ext || null,
            duration: info.duration || null,
            thumbnail: info.thumbnail || null,
            uploader: info.uploader || null,
            http_headers: info.http_headers || {}
        };

    } catch (error) {
        if (is429(error)) {
            consecutive429s++;

            // 2, 4, 8, 16 and up to 30 minutes.
            const cooldownSeconds = Math.min(
                120 * Math.pow(2, consecutive429s - 1),
                1800
            );

            cooldownUntil =
                Date.now() + cooldownSeconds * 1000;

            console.warn(
                `[YouTube] Rate limit detected. Cooling down for ${cooldownSeconds}s`
            );
        }

        console.error(
            `[YouTube] Extraction failed (${format}) - ${videoId}: ${getErrorMessage(error)}`
        );

        throw new Error(getErrorMessage(error));
    }
}

// ============================================================
// SERIALIZED REQUEST PROCESSING
// ============================================================

function queueExtraction(videoId, format) {
    const task = requestQueue.then(async () => {
        const remaining = getCooldownRemaining();

        if (remaining > 0) {
            throw new Error(
                `YouTube temporarily rate-limited. Retry in ${Math.ceil(remaining / 1000)} seconds`
            );
        }

        return performExtraction(videoId, format);
    });

    requestQueue = task.catch(() => {});

    return task;
}

// ============================================================
// PUBLIC FUNCTION
// ============================================================

async function ytDl(url, format = 'mp4') {
    const videoId = extractVideoId(url);

    const selectedFormat = String(format).toLowerCase();

    getFormatSelector(selectedFormat);

    return queueExtraction(videoId, selectedFormat);
}

module.exports = {
    ytDl
};
