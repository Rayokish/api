
'use strict';

const youtubeDlExec = require('youtube-dl-exec');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { promisify } = require('util');
const crypto = require('crypto');

const execFileAsync = promisify(execFile);

const YTDLP_BINARY =
    process.env.YT_DLP_PATH || '/opt/venv/bin/yt-dlp';

const DENO_BINARY =
    process.env.DENO_PATH || '/usr/local/bin/deno';

const EXTRACTION_TIMEOUT = Math.max(
    30000,
    Number(process.env.YT_EXTRACTION_TIMEOUT || 120000)
);

const youtubedl = youtubeDlExec.create(YTDLP_BINARY);

let runtimeCache = null;
let runtimeCacheTime = 0;

const RUNTIME_CACHE_TTL = 5 * 60 * 1000;
let requestQueue = Promise.resolve();
let queuedExtractions = 0;
const MAX_QUEUED_EXTRACTIONS = Math.max(1, Number(process.env.YOUTUBE_MAX_QUEUED) || 20);

function queueExtraction(task) {
    if (queuedExtractions >= MAX_QUEUED_EXTRACTIONS) {
        const error = new Error('YouTube extraction queue is busy; retry shortly');
        error.statusCode = 503;
        throw error;
    }
    queuedExtractions++;
    const current = requestQueue.then(() => task());
    requestQueue = current.catch(() => {});
    return current.finally(() => { queuedExtractions = Math.max(0, queuedExtractions - 1); });
}

// ============================================================
// RUNTIME CHECK
// ============================================================

async function checkRuntime(force = false) {
    if (
        !force &&
        runtimeCache &&
        Date.now() - runtimeCacheTime < RUNTIME_CACHE_TTL
    ) {
        return { ...runtimeCache };
    }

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
            { timeout: 10000 }
        );

        results.ytDlp = true;
        results.ytDlpVersion = result.stdout.trim();

    } catch (error) {
        console.error(
            '[YouTube] yt-dlp check failed:',
            error.message
        );
    }

    try {
        const result = await execFileAsync(
            DENO_BINARY,
            ['--version'],
            { timeout: 10000 }
        );

        results.deno = true;
        results.denoVersion = result.stdout.trim().split('\n')[0];

    } catch (error) {
        console.error(
            '[YouTube] Deno check failed:',
            error.message
        );
    }

    runtimeCache = { ...results };
    runtimeCacheTime = Date.now();

    return results;
}

// ============================================================
// COOKIE MANAGEMENT
// ============================================================

function prepareCookies() {
    const rawCookies = process.env.YT_COOKIES;

    if (!rawCookies || !rawCookies.trim()) {
        return null;
    }

    const normalized = rawCookies
        .replace(/\\n/g, '\n')
        .replace(/\r\n/g, '\n')
        .trim();

    if (
        !normalized.includes('# Netscape HTTP Cookie File') &&
        !normalized.includes('# HTTP Cookie File')
    ) {
        throw new Error(
            'Invalid YouTube cookie format. Use Netscape cookie format.'
        );
    }

    const lines = normalized.split('\n');

    const cookies = lines.filter(line => {
        if (!line.trim() || line.startsWith('#')) {
            return false;
        }

        const fields = line.split('\t');

        return (
            fields.length >= 7 &&
            /(^|\.)youtube\.com$|(^|\.)google\.com$/i.test(fields[0])
        );
    });

    if (!cookies.length) {
        throw new Error(
            'No YouTube or Google cookies were found.'
        );
    }

    const cookieNames = cookies.map(line => line.split('\t')[5]);

    const hasAuthCookie = [
        'SID',
        'HSID',
        'SSID',
        'APISID',
        'SAPISID',
        '__Secure-1PSID',
        '__Secure-3PSID'
    ].some(name => cookieNames.includes(name));

    if (!hasAuthCookie) {
        console.warn(
            '[YouTube] Authentication cookies were not detected.'
        );
    }

    const cookiePath = path.join(
        os.tmpdir(),
        `youtube-${process.pid}-${crypto.randomBytes(8).toString('hex')}.txt`
    );

    const cookieContent = [
        '# Netscape HTTP Cookie File',
        ...cookies
    ].join('\n') + '\n';

    fs.writeFileSync(cookiePath, cookieContent, {
        encoding: 'utf8',
        mode: 0o600,
        flag: 'wx'
    });

    console.log(
        `[YouTube] Loaded ${cookies.length} YouTube/Google cookies.`
    );

    return cookiePath;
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
        error?.killed ||
        error?.signal === 'SIGTERM' ||
        details.includes('timed out') ||
        details.includes('timeout')
    ) {
        return 'YouTube extraction timed out. Please try again.';
    }

    if (
        details.includes('429') ||
        details.includes('too many requests')
    ) {
        return 'YouTube rate limit reached. Please try again later.';
    }

    if (
        details.includes('403') ||
        details.includes('forbidden')
    ) {
        return 'YouTube rejected the request. Check cookies and server access.';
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
        details.includes('nsig') ||
        details.includes('player response') ||
        details.includes('unable to extract')
    ) {
        return 'YouTube player extraction failed. Update yt-dlp and its EJS components.';
    }

    if (
        details.includes('javascript runtime') ||
        details.includes('deno') ||
        details.includes('ejs')
    ) {
        return 'YouTube JavaScript challenge failed. Check Deno and yt-dlp EJS.';
    }

    if (
        details.includes('unable to download webpage') ||
        details.includes('network is unreachable') ||
        details.includes('enotfound') ||
        details.includes('econnreset')
    ) {
        return 'Unable to connect to YouTube. Check server connectivity.';
    }

    if (details.includes('ffmpeg')) {
        return 'FFmpeg is unavailable or audio/video conversion failed.';
    }

    return 'YouTube extraction failed. Check server diagnostics.';
}

// ============================================================
// URL VALIDATION
// ============================================================

function validateYouTubeUrl(url) {
    if (!url || typeof url !== 'string') {
        throw new Error('YouTube URL is required.');
    }

    let parsed;

    try {
        parsed = new URL(
            /^https?:\/\//i.test(url) ? url : `https://${url}`
        );
    } catch (_) {
        throw new Error('Invalid YouTube URL.');
    }

    const hostname = parsed.hostname.toLowerCase();

    const allowedHosts = [
        'youtube.com',
        'www.youtube.com',
        'm.youtube.com',
        'music.youtube.com',
        'youtu.be',
        'www.youtube-nocookie.com'
    ];

    if (!allowedHosts.includes(hostname)) {
        throw new Error('Please provide a valid YouTube URL.');
    }

    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        throw new Error('Invalid YouTube URL protocol.');
    }

    return parsed.toString();
}

// ============================================================
// MAIN YOUTUBE DOWNLOADER
// ============================================================

async function ytDl(url, format = 'mp4') {
    const videoUrl = validateYouTubeUrl(url);

    const selectedFormat =
        String(format).toLowerCase() === 'mp3'
            ? 'mp3'
            : 'mp4';

    return queueExtraction(async () => {
    let cookiesPath = null;

    try {
        console.log(
            `[YouTube] Starting ${selectedFormat.toUpperCase()} extraction.`
        );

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
            noWarnings: true,
            noProgress: true,

            format: selectedFormat === 'mp3'
                ? 'bestaudio/best'
                : 'best[ext=mp4]/bestvideo+bestaudio/best',

            jsRuntimes: `deno:${DENO_BINARY}`,
            remoteComponents: 'ejs:github',

            socketTimeout: 30,
            retries: 2,
            extractorRetries: 2,
            fragmentRetries: 2,

            extractorArgs: 'youtube:player_client=default',

            preferFreeFormats: false
        };

        if (cookiesPath) {
            options.cookies = cookiesPath;
        }

        if (selectedFormat === 'mp3') {
            options.extractAudio = true;
            options.audioFormat = 'mp3';
            options.audioQuality = 0;
        }

        const result = await youtubedl(
            videoUrl,
            options,
            {
                timeout: EXTRACTION_TIMEOUT,
                maxBuffer: 20 * 1024 * 1024,
                killSignal: 'SIGKILL'
            }
        );

        if (!result || !result.id) {
            throw new Error(
                'YouTube returned incomplete extraction metadata.'
            );
        }

        if (
            !result.url &&
            (!Array.isArray(result.formats) || !result.formats.length)
        ) {
            throw new Error(
                'No playable YouTube formats were returned.'
            );
        }

        console.log(
            `[YouTube] Extraction successful: ${result.id}`
        );

        return result;

    } catch (error) {
        console.error(
            '[YouTube] Extraction failed:',
            getErrorDetails(error)
        );

        throw new Error(friendlyError(error));

    } finally {
        if (cookiesPath) {
            try {
                fs.unlinkSync(cookiesPath);
            } catch (_) {}
        }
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
