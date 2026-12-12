
const { execFile } = require("child_process");
const { promisify } = require("util");
const fs = require("fs");

const execFileAsync = promisify(execFile);

const YTDLP_PATH = process.env.YTDLP_PATH || "yt-dlp";
const MAX_MEDIA_ITEMS = 20;
const TIMEOUT_MS = 90000;
const MAX_BUFFER = 15 * 1024 * 1024;

const IMAGE_EXTENSIONS = [
    "jpg",
    "jpeg",
    "png",
    "webp",
    "avif"
];

// Validate Instagram URL.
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

// Safely extract JSON from yt-dlp output.
function parseYtDlpJson(output) {
    const text = String(output || "").trim();

    if (!text) {
        throw new Error("yt-dlp returned empty output");
    }

    // Normal JSON response.
    try {
        return JSON.parse(text);
    } catch {}

    // Recover JSON if non-JSON lines appear before or after it.
    const lines = text.split(/\r?\n/);

    for (const line of lines) {
        const trimmed = line.trim();

        if (!trimmed.startsWith("{")) continue;

        try {
            return JSON.parse(trimmed);
        } catch {}
    }

    // Try the first complete JSON object in the output.
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");

    if (start !== -1 && end > start) {
        try {
            return JSON.parse(text.slice(start, end + 1));
        } catch {}
    }

    // Never log raw output because it may contain sensitive URLs.
    console.error("[Instagram] JSON parsing failed");
    console.error(
        "[Instagram] Output preview:",
        text.slice(0, 200).replace(/[\r\n]+/g, " ")
    );

    throw new Error(
        "Instagram returned invalid JSON. Check whether Instagram returned a login or challenge page."
    );
}

// Select the best available media format.
function getBestFormat(item) {
    const formats = [
        ...(item.requested_formats || []),
        ...(item.formats || [])
    ];

    const combined = formats
        .filter(f =>
            f.url &&
            f.vcodec && f.vcodec !== "none" &&
            f.acodec && f.acodec !== "none"
        )
        .sort((a, b) =>
            (b.height || 0) - (a.height || 0)
        );

    if (combined.length) return combined[0];

    const videos = formats
        .filter(f =>
            f.url &&
            f.vcodec &&
            f.vcodec !== "none"
        )
        .sort((a, b) =>
            (b.height || 0) - (a.height || 0)
        );

    if (videos.length) return videos[0];

    const images = formats.filter(f =>
        f.url &&
        IMAGE_EXTENSIONS.includes(
            (f.ext || "").toLowerCase()
        )
    );

    if (images.length) return images[0];

    if (
        item.url &&
        (
            (item.vcodec && item.vcodec !== "none") ||
            IMAGE_EXTENSIONS.includes((item.ext || "").toLowerCase())
        )
    ) {
        return item;
    }

    return null;
}

// Get thumbnail.
function getThumbnail(item) {
    if (item.thumbnail) return item.thumbnail;

    if (Array.isArray(item.thumbnails)) {
        const available = item.thumbnails.filter(t => t.url);

        if (available.length) {
            return available[available.length - 1].url;
        }
    }

    return null;
}

// Normalize media.
function normalizeMedia(item) {
    if (!item || typeof item !== "object") return null;

    const format = getBestFormat(item);

    if (!format || !format.url) return null;

    const extension = (
        format.ext || item.ext || ""
    ).toLowerCase();

    return {
        type: IMAGE_EXTENSIONS.includes(extension)
            ? "image"
            : "video",
        url: format.url,
        thumbnail: getThumbnail(item),
        width: format.width || item.width || null,
        height: format.height || item.height || null,
        extension: extension || null
    };
}

// Convert errors into readable messages.
function getErrorMessage(error) {
    const stderr = String(error.stderr || "").trim();
    const message = `${error.message || ""}\n${stderr}`;

    if (error.code === "ENOENT") {
        return "yt-dlp is not installed or unavailable";
    }

    if (error.code === "ETIMEDOUT" || error.killed) {
        return "Instagram extraction timed out";
    }

    if (/429|too many requests/i.test(message)) {
        return "Instagram rate limit reached. Try again later.";
    }

    if (/403|forbidden/i.test(message)) {
        return "Instagram returned HTTP 403. Access was blocked.";
    }

    if (/login required|authentication required|challenge_required|checkpoint_required/i.test(message)) {
        return "Instagram requires authentication or account verification.";
    }

    if (/cookies.*(not found|unable to load|invalid)|failed to load cookies/i.test(message)) {
        return "Instagram cookies file could not be loaded. Check your Render Secret File.";
    }

    if (/private|not available|does not exist|unavailable/i.test(message)) {
        return "Instagram media is private or unavailable.";
    }

    if (/unsupported URL/i.test(message)) {
        return "Unsupported Instagram URL";
    }

    const diagnostic = stderr
        .split("\n")
        .filter(Boolean)
        .slice(-3)
        .join(" ")
        .slice(0, 500);

    return diagnostic || error.message || "Instagram extraction failed";
}

// Main downloader.
async function instaDl(url) {
    try {
        if (!url) {
            throw new Error("URL parameter is required");
        }

        const validUrl = validateInstagramUrl(url);
        const cookiesFile = process.env.INSTAGRAM_COOKIES_FILE;

        console.log("[Instagram] Extraction started");
        console.log("[Instagram] yt-dlp:", YTDLP_PATH);
        console.log("[Instagram] Cookies configured:", Boolean(cookiesFile));

        if (cookiesFile) {
            const exists = fs.existsSync(cookiesFile);

            console.log("[Instagram] Cookies file exists:", exists);

            if (!exists) {
                throw new Error(
                    "Instagram cookies file not found. Check Render Secret Files."
                );
            }

            if (!fs.statSync(cookiesFile).isFile()) {
                throw new Error("Instagram cookies path is not a file.");
            }
        }

        const args = [
            "--dump-single-json",
            "--no-playlist",
            "--ignore-config",
            "--no-warnings",
            "--no-progress",
            "--socket-timeout", "25",
            "--retries", "2",
            "--extractor-retries", "2",
            "--playlist-end", String(MAX_MEDIA_ITEMS)
        ];

        if (cookiesFile) {
            args.push("--cookies", cookiesFile);
        }

        args.push(validUrl);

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

        const info = parseYtDlpJson(stdout);

        if (!info || typeof info !== "object") {
            throw new Error("Instagram returned an invalid media response");
        }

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
