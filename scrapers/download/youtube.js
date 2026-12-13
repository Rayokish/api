
const youtubedl = require('youtube-dl-exec');
const fs = require('fs');
const os = require('os');
const path = require('path');

// ============================================================
// CONFIGURATION
// ============================================================

const EXTRACTION_TIMEOUT = 120000;
const MAX_BUFFER = 30 * 1024 * 1024;

const COOKIE_PATH = path.join(
    os.tmpdir(),
    `youtube-cookies-${process.pid}.txt`
);

let cookiesAvailable = false;

// ============================================================
// COOKIE INITIALIZATION
// ============================================================

function initializeCookies() {
    try {
        const cookieContent = process.env.YT_COOKIES;

        if (!cookieContent || !cookieContent.trim()) {
            console.log('[YouTube] No authentication cookies configured');
            return false;
        }

        const normalizedCookies = cookieContent.replace(/\\n/g, '\n').trim();

        if (!normalizedCookies.includes('# Netscape HTTP Cookie File')) {
            console.error('[YouTube] Invalid Netscape cookie file format');
            return false;
        }

        fs.writeFileSync(COOKIE_PATH, normalizedCookies + '\n', {
            encoding: 'utf8',
            mode: 0o600
        });

        fs.chmodSync(COOKIE_PATH, 0o600);

        console.log('[YouTube] Authentication cookies loaded');

        return true;

    } catch (error) {
        console.error('[YouTube] Cookie initialization failed:', error.message);
        return false;
    }
}

cookiesAvailable = initializeCookies();

// ============================================================
// REQUEST QUEUE AND COOLDOWN
// ============================================================

let queue = Promise.resolve();

let cooldownUntil = 0;
let consecutiveRateLimits = 0;

const MAX_COOLDOWN = 30 * 60 * 1000;

function getRemainingCooldown() {
    return Math.max(0, cooldownUntil - Date.now());
}

function activateCooldown() {
    consecutiveRateLimits++;

    const cooldown = Math.min(
        120000 * Math.pow(2, consecutiveRateLimits - 1),
        MAX_COOLDOWN
    );

    cooldownUntil = Date.now() + cooldown;

    console.error(
        `[YouTube] Rate limit detected. Cooldown: ${Math.ceil(cooldown / 1000)} seconds`
    );
}

function queueExtraction(task) {
    const remaining = getRemainingCooldown();

    if (remaining > 0) {
        return Promise.reject(
            new Error(
                `YouTube is temporarily rate-limited. Try again in ${Math.ceil(remaining / 1000)} seconds.`
            )
        );
    }

    const currentTask = queue.then(task);

    queue = currentTask.catch(() => {});

    return currentTask;
}

// ============================================================
// URL VALIDATION
// ============================================================

function extractVideoId(url) {
    try {
        const parsed = new URL(url);

        const hostname = parsed.hostname
            .toLowerCase()
            .replace(/^www\./, '');

        const allowedHosts = [
            'youtube.com',
            'm.youtube.com',
            'music.youtube.com',
            'youtu.be',
            'youtube-nocookie.com'
        ];

        if (!allowedHosts.includes(hostname)) {
            return null;
        }

        if (hostname === 'youtu.be') {
            return parsed.pathname.split('/').filter(Boolean)[0] || null;
        }

        return (
            parsed.searchParams.get('v') ||
            parsed.pathname.match(/\/(?:shorts|embed|live)\/([^/?]+)/)?.[1] ||
            null
        );

    } catch {
        return null;
    }
}

// ============================================================
// ERROR HANDLING
// ============================================================

function getErrorDetails(error) {
    const details = [
        error?.stderr,
        error?.stdout,
        error?.message
    ]
        .filter(Boolean)
        .join('\n');

    return details.slice(0, 5000);
}

function getErrorMessage(error) {
    const details = getErrorDetails(error).toLowerCase();

    if (
        details.includes('429') ||
        details.includes('too many requests')
    ) {
        return 'YouTube is temporarily rate-limiting requests. Please try again later.';
    }

    if (
        details.includes('403') ||
        details.includes('forbidden')
    ) {
        return 'YouTube rejected the request. Please try again later.';
    }

    if (
        details.includes('sign in') ||
        details.includes('login required') ||
        details.includes('authentication')
    ) {
        return 'YouTube requires valid authentication cookies.';
    }

    if (
        details.includes('failed to extract any player response')
    ) {
        return 'YouTube player extraction failed. Check the yt-dlp version and try again.';
    }

    if (
        details.includes('timed out') ||
        details.includes('timeout')
    ) {
        return 'YouTube request timed out. Please try again.';
    }

    return 'YouTube extraction failed. Please try again later.';
}

// ============================================================
// YOUTUBE EXTRACTION
// ============================================================

async function ytDl(url, format = 'mp4') {
    if (!url) {
        throw new Error('YouTube URL is required');
    }

    const videoId = extractVideoId(url);

    if (!videoId) {
        throw new Error('Invalid YouTube URL');
    }

    const selectedFormat = String(format).toLowerCase();

    if (!['mp3', 'mp4'].includes(selectedFormat)) {
        throw new Error('Unsupported format. Use mp3 or mp4.');
    }

    return queueExtraction(async () => {
        console.log(
            `[YouTube] Extraction started (${selectedFormat}) - ${videoId}`
        );

        const options = {
            dumpSingleJson: true,
            noPlaylist: true,

            format: selectedFormat === 'mp3'
                ? 'bestaudio/best'
                : 'best[ext=mp4]/best',

            jsRuntimes: 'deno',

            socketTimeout: 30,
            retries: 1,
            extractorRetries: 1,
            fragmentRetries: 1,

            noProgress: true,
            noWarnings: true
        };

        // Only add cookies when a valid cookie file exists.
        if (cookiesAvailable && fs.existsSync(COOKIE_PATH)) {
            options.cookies = COOKIE_PATH;
        }

        try {
            const result = await youtubedl(
                url,
                options,
                {
                    timeout: EXTRACTION_TIMEOUT,
                    maxBuffer: MAX_BUFFER
                }
            );

            if (!result || typeof result !== 'object') {
                throw new Error('yt-dlp returned an empty response');
            }

            if (!result.id) {
                throw new Error('YouTube video information was not returned');
            }

            consecutiveRateLimits = 0;

            console.log(
                `[YouTube] Extraction successful (${selectedFormat}) - ${videoId}`
            );

            return result;

        } catch (error) {
            const details = getErrorDetails(error);
            const lowerDetails = details.toLowerCase();

            console.error('[YouTube] Extraction diagnostic:', {
                videoId,
                format: selectedFormat,
                error: error.message,
                details
            });

            if (
                lowerDetails.includes('429') ||
                lowerDetails.includes('too many requests')
            ) {
                activateCooldown();
            }

            const friendlyError = new Error(getErrorMessage(error));

            friendlyError.videoId = videoId;
            friendlyError.format = selectedFormat;
            friendlyError.details = details;

            throw friendlyError;
        }
    });
}

// ============================================================
// CLEANUP
// ============================================================

function cleanupCookies() {
    try {
        if (fs.existsSync(COOKIE_PATH)) {
            fs.unlinkSync(COOKIE_PATH);
        }
    } catch (error) {
        console.error('[YouTube] Cookie cleanup failed:', error.message);
    }
}

process.on('exit', cleanupCookies);

// ============================================================
// EXPORTS
// ============================================================

module.exports = {
    ytDl
};
