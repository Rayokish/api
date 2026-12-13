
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

const YTDLP_BINARY = process.env.YT_DLP_PATH ||
    '/opt/venv/bin/yt-dlp';

const DENO_BINARY = '/usr/local/bin/deno';

const EXTRACTION_TIMEOUT = 120000;
const MAX_BUFFER = 30 * 1024 * 1024;
const MAX_COOLDOWN = 30 * 60 * 1000;

const COOKIE_PATH = path.join(
    os.tmpdir(),
    `youtube-cookies-${process.pid}.txt`
);

// ============================================================
// EXECUTABLE INITIALIZATION
// ============================================================

if (!fs.existsSync(YTDLP_BINARY)) {
    throw new Error(
        `[YouTube] yt-dlp executable not found: ${YTDLP_BINARY}`
    );
}

if (typeof youtubeDlExec.create !== 'function') {
    throw new Error(
        '[YouTube] youtube-dl-exec create() is unavailable'
    );
}

const youtubedl = youtubeDlExec.create(YTDLP_BINARY);

console.log('[YouTube] yt-dlp:', YTDLP_BINARY);

// ============================================================
// RUNTIME DIAGNOSTICS
// ============================================================

let runtimeCheckPromise = null;

async function checkRuntime() {
    if (!runtimeCheckPromise) {
        runtimeCheckPromise = (async () => {
            const results = {};

            try {
                const { stdout } = await execFileAsync(
                    YTDLP_BINARY,
                    ['--version'],
                    { timeout: 10000 }
                );

                results.ytDlp = stdout.trim();
            } catch (error) {
                throw new Error(
                    `yt-dlp runtime check failed: ${error.message}`
                );
            }

            try {
                const { stdout } = await execFileAsync(
                    DENO_BINARY,
                    ['--version'],
                    { timeout: 10000 }
                );

                results.deno = stdout.trim().split('\n')[0];
            } catch (error) {
                throw new Error(
                    `Deno runtime check failed: ${error.message}`
                );
            }

            return results;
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
        let cookieContent = process.env.YT_COOKIES;

        if (!cookieContent || !cookieContent.trim()) {
            console.warn(
                '[YouTube] YT_COOKIES environment variable is missing'
            );

            return {
                available: false,
                reason: 'Cookies not configured'
            };
        }

        cookieContent = cookieContent
            .replace(/^\uFEFF/, '')
            .replace(/\\r\\n/g, '\n')
            .replace(/\\n/g, '\n')
            .replace(/\r\n/g, '\n')
            .replace(/\r/g, '\n')
            .trim();

        const validHeader =
            cookieContent.includes('# Netscape HTTP Cookie File') ||
            cookieContent.includes('# HTTP Cookie File');

        if (!validHeader) {
            console.error(
                '[YouTube] Cookie file has an invalid format'
            );

            return {
                available: false,
                reason: 'Invalid cookie format'
            };
        }

        const lines = cookieContent.split('\n');

        const cookieRows = lines.filter(line => {
            const trimmed = line.trim();

            return (
                trimmed &&
                !trimmed.startsWith('#') ||
                trimmed.startsWith('#HttpOnly_')
            );
        });

        const parsedCookies = [];

        for (const line of cookieRows) {
            const fields = line.split('\t');

            if (fields.length < 7) {
                continue;
            }

            const domain = fields[0]
                .replace(/^#HttpOnly_/, '')
                .toLowerCase();

            const cookieName = fields[5];

            parsedCookies.push({
                domain,
                name: cookieName
            });
        }

        if (parsedCookies.length === 0) {
            console.error(
                '[YouTube] No valid cookie entries found'
            );

            return {
                available: false,
                reason: 'Empty cookie file'
            };
        }

        const youtubeCookies = parsedCookies.filter(cookie =>
            cookie.domain === 'youtube.com' ||
            cookie.domain.endsWith('.youtube.com')
        );

        const authenticationNames = [
            'SID',
            'HSID',
            'SSID',
            'APISID',
            'SAPISID',
            '__Secure-1PSID',
            '__Secure-3PSID',
            'LOGIN_INFO'
        ];

        const hasAuthenticationCookie = youtubeCookies.some(
            cookie => authenticationNames.includes(cookie.name)
        );

        if (youtubeCookies.length === 0) {
            console.warn(
                '[YouTube] No youtube.com domain cookies found'
            );
        } else if (!hasAuthenticationCookie) {
            console.warn(
                '[YouTube] YouTube authentication cookies were not detected'
            );
        }

        fs.writeFileSync(
            COOKIE_PATH,
            cookieContent + '\n',
            {
                encoding: 'utf8',
                mode: 0o600
            }
        );

        fs.chmodSync(COOKIE_PATH, 0o600);

        console.log(
            `[YouTube] Cookie file loaded: ${parsedCookies.length} entries`
        );

        console.log(
            `[YouTube] YouTube-domain cookies: ${youtubeCookies.length}`
        );

        return {
            available: true,
            youtubeCookies: youtubeCookies.length,
            hasAuthenticationCookie
        };

    } catch (error) {
        console.error(
            '[YouTube] Cookie initialization failed:',
            error.message
        );

        return {
            available: false,
            reason: error.message
        };
    }
}

const cookieStatus = initializeCookies();

// ============================================================
// REQUEST QUEUE AND RATE LIMITING
// ============================================================

let requestQueue = Promise.resolve();

let cooldownUntil = 0;
let consecutiveRateLimits = 0;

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
        `[YouTube] Rate limit detected. Cooldown: ${
            Math.ceil(cooldown / 1000)
        } seconds`
    );
}

function checkCooldown() {
    const remaining = getRemainingCooldown();

    if (remaining > 0) {
        throw new Error(
            `YouTube is temporarily rate-limited. Try again in ${
                Math.ceil(remaining / 1000)
            } seconds.`
        );
    }
}

function queueExtraction(task) {
    try {
        checkCooldown();
    } catch (error) {
        return Promise.reject(error);
    }

    const currentTask = requestQueue.then(async () => {
        checkCooldown();
        return task();
    });

    requestQueue = currentTask.catch(() => {});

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
// ERROR DIAGNOSTICS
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
        return 'YouTube is temporarily rate-limiting requests. Please try again later.';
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
        return 'YouTube rejected the authentication cookies. Check the cookie session and server access.';
    }

    if (
        details.includes('failed to extract any player response')
    ) {
        return 'YouTube player extraction failed. Check yt-dlp, Deno and EJS runtime support.';
    }

    if (
        details.includes('remote component') ||
        details.includes('yt_dlp_ejs') ||
        details.includes('javascript challenge')
    ) {
        return 'YouTube JavaScript challenge solving failed. Check yt-dlp-ejs and Deno.';
    }

    if (details.includes('no such option')) {
        return 'Invalid yt-dlp option. Check the extraction configuration.';
    }

    if (
        details.includes('timed out') ||
        details.includes('timeout')
    ) {
        return 'YouTube request timed out. Please try again.';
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
                '[YouTube] Runtime error:',
                error.message
            );

            throw new Error(
                'YouTube extraction runtime is unavailable. Check yt-dlp and Deno installation.'
            );
        }

        const options = {
            dumpSingleJson: true,
            noPlaylist: true,

            format: selectedFormat === 'mp3'
                ? 'bestaudio/best'
                : 'best[ext=mp4]/best',

            // Explicit Deno runtime.
            jsRuntimes: `deno:${DENO_BINARY}`,

            // Enable EJS remote challenge components.
            remoteComponents: 'ejs:github',

            socketTimeout: 30,
            retries: 1,
            extractorRetries: 1,
            fragmentRetries: 1,

            noProgress: true,

            // Keep warnings available for diagnostics.
            noWarnings: false
        };

        if (
            cookieStatus.available &&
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

            if (!result || typeof result !== 'object') {
                throw new Error(
                    'yt-dlp returned an empty response'
                );
            }

            if (!result.id) {
                throw new Error(
                    'YouTube video information was not returned'
                );
            }

            consecutiveRateLimits = 0;

            console.log(
                `[YouTube] Extraction successful (${selectedFormat}) - ${videoId}`
            );

            return result;

        } catch (error) {
            const details = getErrorDetails(error);
            const lowerDetails = details.toLowerCase();

            console.error(
                '[YouTube] Extraction failed:',
                {
                    videoId,
                    format: selectedFormat,
                    error: error.message,
                    diagnostic: details
                }
            );

            if (
                lowerDetails.includes('429') ||
                lowerDetails.includes('too many requests')
            ) {
                activateCooldown();
            }

            const friendlyError = new Error(
                getErrorMessage(error)
            );

            friendlyError.videoId = videoId;
            friendlyError.format = selectedFormat;

            // Keep detailed diagnostics in server-side logs.
            friendlyError.diagnosticCode =
                lowerDetails.includes('429')
                    ? 'RATE_LIMIT'
                    : lowerDetails.includes('403')
                        ? 'FORBIDDEN'
                        : lowerDetails.includes('sign in')
                            ? 'AUTHENTICATION'
                            : 'EXTRACTION_FAILED';

            throw friendlyError;
        }
    });
}

// ============================================================
// COOKIE CLEANUP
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
