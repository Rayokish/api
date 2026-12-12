
const { execFile } = require('child_process');
const { promisify } = require('util');

const execFileAsync = promisify(execFile);

const YTDLP_PATH = process.env.YTDLP_PATH || 'yt-dlp';
const MAX_MEDIA_ITEMS = 20;

function validateInstagramUrl(value) {
    let parsed;

    try {
        parsed = new URL(value);
    } catch {
        throw new Error('Invalid Instagram URL');
    }

    const allowedHosts = [
        'instagram.com',
        'www.instagram.com',
        'm.instagram.com'
    ];

    if (
        parsed.protocol !== 'https:' ||
        !allowedHosts.includes(parsed.hostname.toLowerCase())
    ) {
        throw new Error('Only valid Instagram HTTPS URLs are supported');
    }

    if (!/^\/(p|reel|reels|tv)\//.test(parsed.pathname)) {
        throw new Error('Unsupported Instagram post URL');
    }

    return parsed.toString();
}

function getBestFormat(item) {
    if (item.requested_formats?.length) {
        const video = item.requested_formats.find(
            f => f.vcodec && f.vcodec !== 'none'
        );

        if (video?.url) return video;
    }

    if (item.formats?.length) {
        const formats = item.formats
            .filter(f => f.url && f.vcodec !== 'none')
            .sort((a, b) => {
                return (b.height || 0) - (a.height || 0);
            });

        if (formats.length) return formats[0];

        const image = item.formats.find(f =>
            f.url && ['jpg', 'jpeg', 'png', 'webp', 'avif'].includes(f.ext)
        );

        if (image) return image;
    }

    return item.url ? item : null;
}

function normalizeMedia(item) {
    const format = getBestFormat(item);

    if (!format?.url) return null;

    const ext = (format.ext || item.ext || '').toLowerCase();

    const isImage = [
        'jpg',
        'jpeg',
        'png',
        'webp',
        'avif'
    ].includes(ext);

    return {
        type: isImage ? 'image' : 'video',
        url: format.url,
        thumbnail: item.thumbnail || item.thumbnails?.at(-1)?.url || null,
        width: format.width || item.width || null,
        height: format.height || item.height || null,
        extension: ext || null
    };
}

async function instaDl(url) {
    try {
        if (!url) {
            throw new Error('URL parameter is required');
        }

        const validUrl = validateInstagramUrl(url);

        const args = [
            '--dump-single-json',
            '--no-warnings',
            '--socket-timeout', '20',
            '--retries', '2',
            '--extractor-retries', '2',
            '--playlist-end', String(MAX_MEDIA_ITEMS),
            '-f', 'best',
            validUrl
        ];

        // Optional cookie file for content your account is authorized to access.
        if (process.env.INSTAGRAM_COOKIES_FILE) {
            args.push('--cookies', process.env.INSTAGRAM_COOKIES_FILE);
        }

        const { stdout } = await execFileAsync(
            YTDLP_PATH,
            args,
            {
                timeout: 60000,
                maxBuffer: 15 * 1024 * 1024,
                windowsHide: true
            }
        );

        const info = JSON.parse(stdout);

        const entries = Array.isArray(info.entries)
            ? info.entries
            : [info];

        const media = entries
            .slice(0, MAX_MEDIA_ITEMS)
            .map(normalizeMedia)
            .filter(Boolean);

        if (!media.length) {
            throw new Error('No downloadable Instagram media found');
        }

        const first = media[0];

        return {
            title: info.title || info.description || 'Instagram Media',

            video_url: first.type === 'video' ? first.url : null,

            download_url: first.url,

            thumbnail: first.thumbnail || info.thumbnail || null,

            media_type: media.length > 1
                ? 'carousel'
                : first.type,

            media
        };

    } catch (error) {
        let message = error.message || 'Instagram extraction failed';

        if (error.code === 'ENOENT') {
            message = 'yt-dlp is not installed or unavailable';
        } else if (error.killed) {
            message = 'Instagram extraction timed out';
        } else if (error.message?.includes('JSON')) {
            message = 'Instagram returned an invalid media response';
        }

        console.error('[Instagram Downloader]', message);

        throw new Error(message);
    }
}

module.exports = { instaDl };
