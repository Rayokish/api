
'use strict';

const youtubeDlExec = require('youtube-dl-exec');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { promisify } = require('util');

const execFileAsync = promisify(execFile);

// ============================================================
// CONFIGURATION
// ============================================================

const YTDLP_BINARY =
    process.env.YT_DLP_PATH || '/opt/venv/bin/yt-dlp';

const DENO_BINARY = '/usr/local/bin/deno';

const EXTRACTION_TIMEOUT = 120000;
const MAX_BUFFER = 30 * 1024 * 1024;
const MAX_COOLDOWN = 30 * 60 * 1000;

const COOKIE_PATH = path.join(
    os.tmpdir(),
    `youtube-cookies-${process.pid}.txt`
);

// ============================================================
// INITIALIZE YT-DLP
// ============================================================

if (!fs.existsSync(YTDLP_BINARY)) {
    throw new Error(
        `[YouTube] yt-dlp not found: ${YTDLP_BINARY}`
    );
}

if (typeof youtubeDlExec.create !== 'function') {
    throw new Error(
        '[YouTube] youtube-dl-exec create() is unavailable'
    );
}

const youtubedl = youtubeDlExec.create(YTDLP_BINARY);

console.log('[YouTube] Using:', YTDLP_BINARY);

// ============================================================
// RUNTIME CHECK
// ============================================================

let runtimeCheckPromise;

async function checkRuntime() {
    if (!runtimeCheckPromise) {
        runtimeCheckPromise = (async () => {
            const { stdout: ytVersion } = await execFileAsync(
                YTDLP_BINARY,
                ['--version'],
                { timeout: 10000 }
            );

            const { stdout: denoVersion } = await execFileAsync(
                DENO_BINARY,
                ['--version'],
                { timeout: 10000 }
            );

            return {
                ytDlp: ytVersion.trim(),
                deno: denoVersion.trim().split('\n')[0]
            };
        })();
    }

    try {
        return await runtimeCheckPromise;
    } catch (error) {
        runtimeCheckPromise = null;
        throw error;
    }
}

// ============================================================
// COOKIE INITIALIZATION
// ============================================================

function initializeCookies() {
    try {
        let content = process.env.YT_COOKIES;

        if (!content || !content.trim()) {
            console.warn('[YouTube] YT_COOKIES not configured');
            return false;
        }

        content = content
            .replace(/^\uFEFF/, '')
            .replace(/\\r\\n/g, '\n')
            .replace(/\\n/g, '\n')
            .replace(/\r\n/g, '\n')
            .replace(/\r/g, '\n')
            .trim();

        if (
            !content.includes('# Netscape HTTP Cookie File') &&
            !content.includes('# HTTP Cookie File')
        ) {
            console.error('[YouTube] Invalid cookie file format');
            return false;
        }

        const rows = content.split('\n').filter(line => {
            const value = line.trim();

            return value &&
                (!value.startsWith('#') ||
                 value.startsWith('#HttpOnly_'));
        });

        const cookies = rows
            .map(line => {
                const fields = line.split('\t');

                if (fields.length < 7) return null;

                return {
                    domain: fields[0]
                        .replace(/^#HttpOnly_/, '')
                        .toLowerCase(),
                    name: fields[5]
                };
            })
            .filter(Boolean);

        if (!cookies.length) {
            console.error('[YouTube] Cookie file contains no valid entries');
            return false;
        }

        const youtubeCookies = cookies.filter(cookie =>
            cookie.domain === 'youtube.com' ||
            cookie.domain.endsWith('.youtube.com')
        );

        console.log(
            `[YouTube] Cookie entries: ${cookies.length}`
        );

        console.log(
            `[YouTube] YouTube-domain entries: ${youtubeCookies.length}`
        );

        fs.writeFileSync(
            COOKIE_PATH,
            content + '\n',
            {
                encoding: 'utf8',
                mode: 0o600
            }
        );

        fs.chmodSync(COOKIE_PATH, 0o600);

        console.log('[YouTube] Cookie file loaded');

        return true;

    } catch (error) {
        console.error(
            '[YouTube] Cookie initialization failed:',
            error.message
        );

        return false;
    }
}

const cookiesAvailable = initializeCookies();

// ============================================================
// REQUEST QUEUE AND COOLDOWN
// ============================================================

let requestQueue = Promise.resolve();
let cooldownUntil = 0;
let consecutiveRateLimits = 0;

function checkCooldown() {
    const remaining = cooldownUntil - Date.now();

    if (remaining > 0) {
        throw new Error(
            `YouTube rate-limited. Retry in ${
                Math.ceil(remaining / 1000)
            } seconds.`
        );
    }
}

function activateCooldown() {
    consecutiveRateLimits++;

    const duration = Math.min(
        120000 * Math.pow(2, consecutiveRateLimits - 1),
        MAX_COOLDOWN
    );

    cooldownUntil = Date.now() + duration;

    console.error(
        `[YouTube] Rate-limit cooldown: ${
            Math.ceil(duration / 1000)
        } seconds`
    );
}

function queueExtraction(task) {
    try {
        checkCooldown();
    } catch (error) {
        return Promise.reject(error);
    }

    const current = requestQueue.then(async () => {
        checkCooldown();
        return task();
    });

    requestQueue = current.catch(() => {});

    return current;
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

        const allowed = [
            'youtube.com',
            'm.youtube.com',
            'music.youtube.com',
            'youtu.be',
            'youtube-nocookie.com'
        ];

        if (!allowed.includes(hostname)) {
            return null;
        }

        if (hostname === 'youtu.be') {
            return parsed.pathname
                .split('/')
                .filter(Boolean)[0] || null;
        }

        return (
            parsed.searchParams.get('v') ||
            parsed.pathname.match(
                /\/(?:shorts|embed|live)\/([^/?]+)/
            )?.[1] ||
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
    return [
        error?.stderr,
        error?.stdout,
        error?.message
    ]
        .filter(Boolean)
        .join('\n')
        .slice(0, 8000);
}

function getErrorMessage(error) {
    const details = getErrorDetails(error).toLowerCase();

    if (
        details.includes('429') ||
        details.includes('too many requests')
    ) {
        return 'YouTube is temporarily rate-limiting requests. Try again later.';
    }

    if (
        details.includes('403') ||
        details.includes('forbidden')
    ) {
        return 'YouTube rejected the request. Authentication or server access may be restricted.';
    }

    if (
        details.includes('sign in') ||
        details.includes('login required') ||
        details.includes('authentication') ||
        details.includes('cookies are no longer valid') ||
        details.includes('confirm you are not a bot')
    ) {
        return 'YouTube rejected the authentication cookies. Check the cookie session.';
    }

    if (
        details.includes('failed to extract any player response')
    ) {
        return 'YouTube player extraction failed. Check yt-dlp and JavaScript runtime support.';
    }

    if (
        details.includes('remote component') ||
        details.includes('yt_dlp_ejs') ||
        details.includes('javascript challenge')
    ) {
        return 'YouTube JavaScript challenge solving failed. Check Deno and yt-dlp-ejs.';
    }

    if (details.includes('no such option')) {
        return 'Invalid yt-dlp option. Check extraction configuration.';
    }

    if (
        details.includes('timed out') ||
        details.includes('timeout')
    ) {
        return 'YouTube request timed out. Try again later.';
    }

    return 'YouTube extraction failed. Check server diagnostics.';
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

        try {
            const runtime = await checkRuntime();

            console.log(
                `[YouTube] Runtime: yt-dlp ${runtime.ytDlp}, ${runtime.deno}`
            );

        } catch (error) {
            console.error(
                '[YouTube] Runtime check failed:',
                error.message
            );

            throw new Error(
                'YouTube runtime unavailable. Check yt-dlp and Deno.'
            );
        }

        const options = {
            dumpSingleJson: true,
            noPlaylist: true,

            format: selectedFormat === 'mp3'
                ? 'bestaudio/best'
                : 'best[ext=mp4]/best',

            jsRuntimes: `deno:${DENO_BINARY}`,
            remoteComponents: 'ejs:github',

            socketTimeout: 30,
            retries: 1,
            extractorRetries: 1,
            fragmentRetries: 1,

            noProgress: true
        };

        if (
            cookiesAvailable &&
            fs.existsSync(COOKIE_PATH)
        ) {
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

            if (!result || typeof result !== 'object' || !result.id) {
                throw new Error('Invalid yt-dlp response');
            }

            consecutiveRateLimits = 0;

            console.log(
                `[YouTube] Extraction successful (${selectedFormat}) - ${videoId}`
            );

            return result;

        } catch (error) {
            const details = getErrorDetails(error);
            const lower = details.toLowerCase();

            console.error('[YouTube] Extraction diagnostic:', {
                videoId,
                format: selectedFormat,
                error: error.message,
                details
            });

            if (
                lower.includes('429') ||
                lower.includes('too many requests')
            ) {
                activateCooldown();
            }

            const friendlyError = new Error(
                getErrorMessage(error)
            );

            friendlyError.videoId = videoId;
            friendlyError.format = selectedFormat;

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
        console.error(
            '[YouTube] Cookie cleanup failed:',
            error.message
        );
    }
}

process.on('exit', cleanupCookies);

// ============================================================
// EXPORTS
// ============================================================

module.exports = {
    ytDl,
    checkRuntime
};
