
const youtubedl = require('youtube-dl-exec');

const EXTRACTION_TIMEOUT = 90000;
const MAX_BUFFER = 20 * 1024 * 1024;

const YOUTUBE_HOSTS = new Set([
    'youtube.com',
    'www.youtube.com',
    'm.youtube.com',
    'music.youtube.com',
    'youtu.be',
    'www.youtu.be'
]);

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
        return 'YouTube extraction failed. The upstream player response could not be retrieved';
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
        return 'YouTube rejected the extraction request';
    }

    return 'YouTube extraction failed. Please try again later';
}

async function ytDl(url, format = 'mp4') {
    const videoId = extractVideoId(url);
    const selectedFormat = String(format).toLowerCase();
    const videoUrl = `https://www.youtube.com/watch?v=${videoId}`;

    console.log(
        `[YouTube] Extraction started (${selectedFormat}) - ${videoId}`
    );

    try {
        const info = await youtubedl(
            videoUrl,
            {
                dumpSingleJson: true,
                noPlaylist: true,
                verbose: true,
                format: getFormatSelector(selectedFormat),

                // JavaScript challenge runtime
                jsRuntimes: 'deno',

                // Let yt-dlp use its default YouTube clients
                socketTimeout: 30,
                retries: 2,
                extractorRetries: 2,
                fragmentRetries: 2,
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

        console.log(
            `[YouTube] Extraction successful (${selectedFormat}) - ${videoId}`
        );

        return {
            format: selectedFormat,
            title: info.title || 'YouTube Media',
            download_url: info.url
        };

    } catch (error) {
        console.error(
            `[YouTube] Extraction failed (${selectedFormat})`
        );

        console.error(
            '[YouTube] Details:',
            error?.stderr || error?.message || error
        );

        console.error(
            '[YouTube] Exit code:',
            error?.code ?? 'unknown'
        );

        throw new Error(getErrorMessage(error));
    }
}

module.exports = {
    ytDl
};
