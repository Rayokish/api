
const youtubeDlExec = require('youtube-dl-exec');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { promisify } = require('util');

const execFileAsync = promisify(execFile);

const YTDLP_BINARY =
    process.env.YT_DLP_PATH || '/opt/venv/bin/yt-dlp';

const DENO_BINARY =
    process.env.DENO_PATH || '/usr/local/bin/deno';

const youtubedl = youtubeDlExec.create(YTDLP_BINARY);

// ============================================================
// SERIAL REQUEST QUEUE
// No application-level cooldown or rate-limit timer.
// ============================================================

let requestQueue = Promise.resolve();

function queueExtraction(task) {
    const current = requestQueue.then(() => task());

    requestQueue = current.catch(() => {});

    return current;
}

// ============================================================
// RUNTIME CHECK
// ============================================================

async function checkRuntime() {
    const results = {
        ytDlp: false,
        deno: false,
        ytDlpVersion: null,
        denoVersion: null
    };

    try {
        const result = await execFileAsync(
            YTDLP_BINARY,
            ['--version'],
            { timeout: 15000 }
        );

        results.ytDlp = true;
        results.ytDlpVersion = result.stdout.trim();
    } catch (error) {
        console.error('[YouTube] yt-dlp runtime check failed:', error.message);
    }

    try {
        const result = await execFileAsync(
            DENO_BINARY,
            ['--version'],
            { timeout: 15000 }
        );

        results.deno = true;
        results.denoVersion = result.stdout.trim().split('\n')[0];
    } catch (error) {
        console.error('[YouTube] Deno runtime check failed:', error.message);
    }

    return results;
}

// ============================================================
// COOKIE MANAGEMENT
// ============================================================

let cookieFile = null;

function prepareCookies() {
    const rawCookies = process.env.YT_COOKIES;

    if (!rawCookies || !rawCookies.trim()) {
        return null;
    }

    if (cookieFile && fs.existsSync(cookieFile)) {
        return cookieFile;
    }

    try {
        const normalized = rawCookies
            .replace(/\\n/g, '\n')
            .replace(/\r\n/g, '\n')
            .trim();

        if (!normalized.includes('# Netscape HTTP Cookie File') &&
            !normalized.includes('# HTTP Cookie File')) {
            throw new Error(
                'Cookie file is not in Netscape format.'
            );
        }

        const lines = normalized
            .split('\n')
            .filter(line => line.trim() && !line.startsWith('#'));

        const youtubeCookies = lines.filter(line =>
            /(^|\.)youtube\.com|(^|\.)google\.com|(^|\.)youtube\.googleapis\.com/i.test(line)
        );

        const authCookieNames = [
            'SID',
            'HSID',
            'SSID',
            'APISID',
            'SAPISID',
            '__Secure-1PSID',
            '__Secure-3PSID'
        ];

        const cookieNames = youtubeCookies.map(line => {
            const fields = line.split('\t');
            return fields[5];
        });

        const hasAuthCookie = authCookieNames.some(name =>
            cookieNames.includes(name)
        );

        console.log(
            `[YouTube] Cookie file loaded: ${youtubeCookies.length} YouTube/Google cookies.`
        );

        if (!youtubeCookies.length) {
            throw new Error('No YouTube or Google cookies found.');
        }

        if (!hasAuthCookie) {
            console.warn(
                '[YouTube] Expected authentication cookies were not detected.'
            );
        }

        cookieFile = path.join(
            os.tmpdir(),
            `youtube-cookies-${process.pid}.txt`
        );

        fs.writeFileSync(cookieFile, normalized + '\n', {
            encoding: 'utf8',
            mode: 0o600
        });

        try {
            fs.chmodSync(cookieFile, 0o600);
        } catch (_) {}

        return cookieFile;

    } catch (error) {
        console.error(
            '[YouTube] Cookie preparation failed:',
            error.message
        );

        throw new Error('YouTube cookie configuration is invalid.');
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
        .trim();
}

function friendlyError(error) {
    const details = getErrorDetails(error).toLowerCase();

    if (
        details.includes('429') ||
        details.includes('too many requests')
    ) {
        return 'YouTube rejected the request due to its rate limit. Please try again later.';
    }

    if (
        details.includes('403') ||
        details.includes('forbidden')
    ) {
        return 'YouTube rejected the request. Check authentication cookies and server access.';
    }

    if (
        details.includes('sign in') ||
        details.includes('authentication') ||
        details.includes('cookies') ||
        details.includes('login required')
    ) {
        return 'YouTube requires valid authentication cookies.';
    }

    if (
        details.includes('player response') ||
        details.includes('unable to extract') ||
        details.includes('nsig extraction')
    ) {
        return 'YouTube player extraction failed. Check the yt-dlp version and JavaScript runtime.';
    }

    if (
        details.includes('ejs') ||
        details.includes('javascript runtime') ||
        details.includes('deno')
    ) {
        return 'YouTube JavaScript challenge support failed. Check Deno and yt-dlp EJS components.';
    }

    if (
        details.includes('no such option') ||
        details.includes('invalid option')
    ) {
        return 'Invalid yt-dlp option. Check the extraction configuration.';
    }

    if (
        details.includes('unable to download webpage') ||
        details.includes('network is unreachable') ||
        details.includes('timed out') ||
        details.includes('enotfound')
    ) {
        return 'Unable to connect to YouTube. Check the server network connection.';
    }

    return 'YouTube extraction failed. Check the server logs for details.';
}

// ============================================================
// MAIN YOUTUBE DOWNLOADER
// ============================================================

async function ytDl(url, format = 'mp4') {
    if (!url || typeof url !== 'string') {
        throw new Error('YouTube URL is required.');
    }

    const isYouTubeUrl =
        /^(https?:\/\/)?(www\.|m\.)?(youtube\.com|youtu\.be)\//i.test(url);

    if (!isYouTubeUrl) {
        throw new Error('Please provide a valid YouTube URL.');
    }

    const selectedFormat =
        String(format).toLowerCase() === 'mp3' ? 'mp3' : 'mp4';

    return queueExtraction(async () => {
        console.log(
            `[YouTube] Starting ${selectedFormat.toUpperCase()} extraction.`
        );

        let cookiesPath = null;

        try {
            const runtime = await checkRuntime();

            if (!runtime.ytDlp) {
                throw new Error('yt-dlp binary is unavailable.');
            }

            if (!runtime.deno) {
                throw new Error('Deno JavaScript runtime is unavailable.');
            }

            console.log(
                `[YouTube] yt-dlp version: ${runtime.ytDlpVersion}`
            );

            cookiesPath = prepareCookies();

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

            if (cookiesPath) {
                options.cookies = cookiesPath;
            }

            const result = await youtubedl(
                url,
                options
            );

            if (!result) {
                throw new Error('yt-dlp returned an empty result.');
            }

            if (!result.url && !result.formats) {
                throw new Error(
                    'YouTube extraction returned no playable formats.'
                );
            }

            console.log(
                `[YouTube] ${selectedFormat.toUpperCase()} extraction successful.`
            );

            return result;

        } catch (error) {
            const details = getErrorDetails(error);

            console.error(
                '[YouTube] Extraction diagnostic:',
                details || error.message
            );

            throw new Error(friendlyError(error));

        } finally {
            // Keep the temporary cookie file for reuse during this
            // process. It contains credentials and is never logged.
        }
    });
}

// ============================================================
// EXPORTS
// ============================================================

module.exports = {
    ytDl,
    checkRuntime
};
