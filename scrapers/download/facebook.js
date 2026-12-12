
const { spawn } = require("child_process");

const PYTHON_BIN = process.env.PYTHON_BIN || "python3";
const TIMEOUT_MS = 60000;

function validateFacebookUrl(value) {
    let parsed;

    try {
        parsed = new URL(value);
    } catch {
        throw new Error("Invalid Facebook URL");
    }

    const host = parsed.hostname.toLowerCase();

    const allowed =
        host === "facebook.com" ||
        host.endsWith(".facebook.com") ||
        host === "fb.watch" ||
        host === "fb.com" ||
        host.endsWith(".fb.com");

    if (!["http:", "https:"].includes(parsed.protocol) || !allowed) {
        throw new Error("Please provide a valid Facebook video URL");
    }

    return parsed.href;
}

function runYtDlp(url) {
    return new Promise((resolve, reject) => {
        const args = [
            "-m",
            "yt_dlp",
            "--dump-single-json",
            "--no-warnings",
            "--no-playlist",
            "--socket-timeout", "20",
            "--retries", "2",
            "--extractor-retries", "2",
            url
        ];

        const child = spawn(PYTHON_BIN, args, {
            stdio: ["ignore", "pipe", "pipe"],
            env: process.env
        });

        let stdout = "";
        let stderr = "";
        let settled = false;

        const finish = (error, result) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);

            if (error) reject(error);
            else resolve(result);
        };

        const timer = setTimeout(() => {
            child.kill("SIGKILL");
            finish(new Error("Facebook extraction timed out"));
        }, TIMEOUT_MS);

        child.stdout.on("data", chunk => {
            stdout += chunk.toString();

            if (stdout.length > 5 * 1024 * 1024) {
                child.kill("SIGKILL");
                finish(new Error("yt-dlp response exceeded size limit"));
            }
        });

        child.stderr.on("data", chunk => {
            stderr += chunk.toString();
            if (stderr.length > 20000) {
                stderr = stderr.slice(-20000);
            }
        });

        child.on("error", error => {
            finish(new Error(`Unable to start yt-dlp: ${error.message}`));
        });

        child.on("close", code => {
            if (code !== 0) {
                const detail = stderr.trim() || `Process exited with code ${code}`;
                return finish(new Error(`Facebook extraction failed: ${detail}`));
            }

            try {
                const info = JSON.parse(stdout.trim());

                if (!info || !info.formats) {
                    throw new Error("No video metadata returned");
                }

                finish(null, info);
            } catch (error) {
                finish(new Error(`Invalid yt-dlp response: ${error.message}`));
            }
        });
    });
}

function getVideoLinks(info) {
    const formats = (info.formats || [])
        .filter(format =>
            format.url &&
            format.vcodec &&
            format.vcodec !== "none"
        );

    const progressive = formats.filter(format =>
        format.acodec && format.acodec !== "none"
    );

    const hd = progressive
        .filter(format => (format.height || 0) >= 720)
        .sort((a, b) => (b.height || 0) - (a.height || 0))[0];

    const sd = progressive
        .filter(format => (format.height || 0) < 720)
        .sort((a, b) => (b.height || 0) - (a.height || 0))[0];

    // Prefer a progressive format because it contains both audio and video.
    // Fall back to yt-dlp's selected combined format if available.
    const fallback = info.url
        ? info
        : null;

    return {
        hd: hd?.url || null,
        sd: sd?.url || null,
        fallback: fallback?.url || null
    };
}

async function fbkDl(facebookUrl) {
    if (!facebookUrl) {
        throw new Error("url parameter is required");
    }

    const videoUrl = validateFacebookUrl(facebookUrl);

    console.log("[Facebook] Extraction started");

    const info = await runYtDlp(videoUrl);
    const links = getVideoLinks(info);

    const downloadUrl =
        links.hd ||
        links.sd ||
        links.fallback;

    if (!downloadUrl) {
        throw new Error(
            "No downloadable video format found. The video may be private, restricted, or require authentication."
        );
    }

    console.log("[Facebook] Extraction successful");

    return {
        title: info.title || "Facebook Video",
        hd: links.hd,
        sd: links.sd,
        download_url: downloadUrl
    };
}

module.exports = { fbkDl };
