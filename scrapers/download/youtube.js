
const youtubedl = require('youtube-dl-exec');

const YOUTUBE_REGEX = /^[a-zA-Z0-9_-]{11}$/;

/**
 * Extract and normalize YouTube video ID.
 * Supports:
 * - youtube.com/watch?v=
 * - youtu.be/
 * - youtube.com/shorts/
 * - youtube.com/live/
 * - youtube.com/embed/
 * - youtube-nocookie.com/embed/
 */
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

    if (hostname.includes('youtu.be')) {
        videoId = parsed.pathname.split('/').filter(Boolean)[0];
    } else if (parsed.pathname === '/watch') {
        videoId = parsed.searchParams.get('v');
    } else {
        const match = parsed.pathname.match(
            /^\/(?:shorts|live|embed|v)\/([a-zA-Z0-9_-]{11})/
        );

        if (match) {
            videoId = match[1];
        }
    }

    if (!videoId || !YOUTUBE_REGEX.test(videoId)) {
        throw new Error('Invalid or unsupported YouTube video URL');
    }

    return videoId;
}

/**
 * YouTube direct media extractor.
 *
 * @param {string} url YouTube URL
 * @param {'mp3'|'mp4'} format Requested format
 */
async function ytDl(url, format) {
    try {
        if (!['mp3', 'mp4'].includes(format)) {
            throw new Error(
                "Invalid format. Only 'mp3' or 'mp4' are supported"
            );
        }

        const videoId = extractVideoId(url);

        const videoUrl = `https://www.youtube.com/watch?v=${videoId}`;

        // Select one directly accessible media stream.
        // Direct URLs cannot merge separate DASH audio/video streams.
        const formatSelector = format === 'mp3'
            ? 'bestaudio[acodec!=none]/bestaudio'
            : 'best[ext=mp4][vcodec!=none][acodec!=none]';

        const info = await youtubedl(videoUrl, {
            dumpSingleJson: true,
            noWarnings: true,
            noPlaylist: true,
            quiet: true,
            noCheckCertificates: false,
            format: formatSelector,
            socketTimeout: 20,
            retries: 2,
            extractorRetries: 2
        }, {
            timeout: 45000,
            maxBuffer: 10 * 1024 * 1024
        });

        if (!info || typeof info !== 'object') {
            throw new Error('YouTube returned invalid video information');
        }

        // yt-dlp returns the selected stream URL for single-format extraction.
        let downloadUrl = info.url;

        // Fallback to the selected download format, if available.
        if (!downloadUrl && Array.isArray(info.requested_downloads)) {
            downloadUrl = info.requested_downloads[0]?.url;
        }

        if (!downloadUrl || !/^https?:\/\//i.test(downloadUrl)) {
            throw new Error(
                'Could not extract a direct YouTube media URL'
            );
        }

        const actualFormat = info.ext || 'unknown';

        return {
            format: format,
            title: info.title || 'YouTube Media',
            duration: info.duration || 0,
            thumbnail: info.thumbnail || null,
            download_url: downloadUrl,
            ext: actualFormat
        };

    } catch (error) {
        console.error('[YouTube] Extraction failed:', error.message);

        throw new Error(
            error.message || 'Failed to process YouTube link'
        );
    }
}

module.exports = { ytDl };
