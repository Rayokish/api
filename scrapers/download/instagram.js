
const { execFile } = require("child_process");
const { promisify } = require("util");

const execFileAsync = promisify(execFile);

const YTDLP_PATH = process.env.YTDLP_PATH || "yt-dlp";
const MAX_MEDIA_ITEMS = 20;
const TIMEOUT_MS = 60000;
const MAX_BUFFER = 15 * 1024 * 1024;

const IMAGE_EXTENSIONS = [
    "jpg",
    "jpeg",
    "png",
    "webp",
    "avif"
];

// Validate Instagram URLs.
function validateInstagramUrl(value) {
    let parsed;

    try {
        parsed = new URL(value);
    } catch {
        throw new Error("Invalid Instagram URL");
    }

    const allowedHosts = [
        "instagram.com",
        "www.instagram.com",
        "m.instagram.com"
    ];

    if (
        parsed.protocol !== "https:" ||
        !allowedHosts.includes(parsed.hostname.toLowerCase())
    ) {
        throw new Error("Only valid Instagram HTTPS URLs are supported");
    }

    if (!/^\/(p|reel|reels|tv)\//.test(parsed.pathname)) {
        throw new Error("Unsupported Instagram post URL");
    }

    return parsed.toString();
}

// Select the best available media format.
function getBestFormat(item) {
    const formats = [
        ...(item.requested_formats || []),
        ...(item.formats || [])
    ];

    // Prefer combined audio and video.
    const combinedFormats = formats
        .filter(format =>
            format.url &&
            format.vcodec &&
            format.vcodec !== "none" &&
            format.acodec &&
            format.acodec !== "none"
        )
        .sort((a, b) => {
            const heightDifference =
                (b.height || 0) - (a.height || 0);

            if (heightDifference !== 0) {
                return heightDifference;
            }

            return (b.tbr || 0) - (a.tbr || 0);
        });

    if (combinedFormats.length) {
        return combinedFormats[0];
    }

    // Fallback: video-only formats.
    const videoFormats = formats
        .filter(format =>
            format.url &&
            format.vcodec &&
            format.vcodec !== "none"
        )
        .sort((a, b) => {
            const heightDifference =
                (b.height || 0) - (a.height || 0);

            if (heightDifference !== 0) {
                return heightDifference;
            }

            return (b.tbr || 0) - (a.tbr || 0);
        });

    if (videoFormats.length) {
        return videoFormats[0];
    }

    // Handle image formats.
    const imageFormats = formats.filter(format =>
        format.url &&
        IMAGE_EXTENSIONS.includes(
            (format.ext || "").toLowerCase()
        )
    );

    if (imageFormats.length) {
        return imageFormats[0];
    }

    // Direct combined media URL.
    if (
        item.url &&
        item.vcodec &&
        item.vcodec !== "none" &&
        item.acodec &&
        item.acodec !== "none"
    ) {
        return item;
    }

    // Direct video-only URL.
    if (
        item.url &&
        item.vcodec &&
        item.vcodec !== "none"
    ) {
        return item;
    }

    // Direct image URL.
    if (
        item.url &&
        IMAGE_EXTENSIONS.includes(
            (item.ext || "").toLowerCase()
        )
    ) {
        return item;
    }

    return null;
}

// Extract thumbnail.
function getThumbnail(item) {
    if (item.thumbnail) {
        return item.thumbnail;
    }

    if (
        Array.isArray(item.thumbnails) &&
        item.thumbnails.length
    ) {
        const thumbnails = item.thumbnails.filter(t => t.url);

        return thumbnails.length
            ? thumbnails[thumbnails.length - 1].url
            : null;
    }

    return null;
}

// Normalize individual media items.
function normalizeMedia(item) {
    if (!item || typeof item !== "object") {
        return null;
    }

    const format = getBestFormat(item);

    if (!format?.url) {
        return null;
    }

    const extension = (
        format.ext ||
        item.ext ||
        ""
    ).toLowerCase();

    const isImage = IMAGE_EXTENSIONS.includes(extension);

    return {
        type: isImage ? "image" : "video",
        url: format.url,
        thumbnail: getThumbnail(item),
        width: format.width || item.width || null,
        height: format.height || item.height || null,
        extension: extension || null
    };
}

// Convert yt-dlp errors into readable messages.
function getErrorMessage(error) {
    const stderr = String(error.stderr || "").trim();
    const message = `${error.message || ""}\n${stderr}`;

    if (error.code === "ENOENT") {
        return "yt-dlp is not installed or unavailable";
    }

    if (error.killed || error.code === "ETIMEDOUT") {
        return "Instagram extraction timed out";
    }

    if (/empty media response|login required|cookies|authentication/i.test(message)) {
        return "Instagram requires authentication or restricted this media. Configure a valid Instagram cookies file.";
    }

    if (/private|not available|does not exist|unavailable/i.test(message)) {
        return "Instagram media is private, unavailable, or inaccessible.";
    }

    if (/Unsupported URL/i.test(message)) {
        return "Unsupported Instagram URL";
    }

    if (/429|too many requests/i.test(message)) {
        return "Instagram rate limit reached. Try again later.";
    }

    if (/403|forbidden/i.test(message)) {
        return "Instagram blocked the extraction request.";
    }

    if (/JSON|no valid JSON/i.test(message)) {
        return "Instagram returned an invalid media response";
    }

    const diagnostic = stderr
        .split("\n")
        .filter(Boolean)
        .slice(-3)
        .join(" ")
        .slice(0, 500);

    return diagnostic || "Instagram extraction failed";
}

// Main Instagram downloader.
async function instaDl(url) {
    try {
        if (!url) {
            throw new Error("URL parameter is required");
        }

        const validUrl = validateInstagramUrl(url);

        const args = [
            "--dump-single-json",
            "--simulate",
            "--ignore-config",
            "--no-warnings",
            "--socket-timeout", "20",
            "--retries", "2",
            "--extractor-retries", "2",
            "--playlist-end", String(MAX_MEDIA_ITEMS)
        ];

        // Use Render Secret File when configured.
        const cookiesFile = process.env.INSTAGRAM_COOKIES_FILE;

        if (cookiesFile) {
            args.push("--cookies", cookiesFile);
        }

        // URL must come after yt-dlp options.
        args.push(validUrl);

        console.log("[Instagram] Extraction started");

        const { stdout } = await execFileAsync(
            YTDLP_PATH,
            args,
            {
                timeout: TIMEOUT_MS,
                maxBuffer: MAX_BUFFER,
                windowsHide: true,
                encoding: "utf8"
            }
        );

        let info;

        try {
            info = JSON.parse(stdout);
        } catch {
            throw new Error("Instagram returned an invalid media response");
        }

        // Support single posts and carousel entries.
        const entries = Array.isArray(info.entries)
            ? info.entries
            : [info];

        const media = entries
            .slice(0, MAX_MEDIA_ITEMS)
            .map(normalizeMedia)
            .filter(Boolean);

        if (!media.length) {
            throw new Error(
                "No downloadable Instagram media found. The post may be private, restricted, or unsupported."
            );
        }

        const first = media[0];

        console.log(
            `[Instagram] Extraction successful (${media.length} media item(s))`
        );

        return {
            title:
                info.title ||
                info.description ||
                "Instagram Media",

            video_url:
                first.type === "video"
                    ? first.url
                    : null,

            download_url: first.url,

            thumbnail:
                first.thumbnail ||
                info.thumbnail ||
                null,

            media_type:
                media.length > 1
                    ? "carousel"
                    : first.type,

            media
        };

    } catch (error) {
        const message = getErrorMessage(error);

        console.error("[Instagram Downloader]", message);

        throw new Error(message);
    }
}

module.exports = { instaDl };
