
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
            "-f", "best",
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

            if (stdout.length > 10 * 1024 * 1024) {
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
                const detail = stderr.trim() ||
                    `Process exited with code ${code}`;

                return finish(
                    new Error(`Facebook extraction failed: ${detail}`)
                );
            }

            try {
                finish(null, JSON.parse(stdout.trim()));
            } catch {
                finish(new Error("Invalid yt-dlp JSON response"));
            }
        });
    });
}

function getVideoFormats(info) {
    const formats = [
        ...(info.formats || []),
        ...(info.requested_formats || []),
        ...(info.requested_downloads || [])
    ];

    const unique = new Map();

    for (const format of formats) {
        if (
            format.url &&
            format.vcodec &&
            format.vcodec !== "none"
        ) {
            unique.set(format.url, format);
        }
    }

    return [...unique.values()].sort((a, b) => {
        return (
            (b.height || 0) - (a.height || 0) ||
            (b.tbr || 0) - (a.tbr || 0)
        );
    });
}

async function fbkDl(facebookUrl) {
    if (!facebookUrl) {
        throw new Error("url parameter is required");
    }

    const videoUrl = validateFacebookUrl(facebookUrl);

    console.log("[Facebook] Extraction started");

    const info = await runYtDlp(videoUrl);

    const formats = getVideoFormats(info);

    // Prefer a format containing both video and audio.
    const combined = formats.filter(format =>
        format.acodec &&
        format.acodec !== "none"
    );

    const hdFormat =
        combined.find(format => (format.height || 0) >= 720) ||
        formats.find(format => (format.height || 0) >= 720);

    const sdFormat =
        combined.find(format => (format.height || 0) < 720) ||
        formats.find(format => (format.height || 0) < 720);

    // Prefer yt-dlp's selected format, then the best available direct URL.
    const selected =
        info.requested_downloads?.find(item => item.url) ||
        (info.url ? info : null) ||
        combined[0] ||
        formats[0];

    const downloadUrl = selected?.url || null;

    if (!downloadUrl) {
        const available = (info.formats || [])
            .map(format =>
                `${format.format_id || "?"}:${format.vcodec || "?"}/${format.acodec || "?"}`
            )
            .slice(0, 10)
            .join(", ");

        console.error("[Facebook] No usable URL. Formats:", available);

        throw new Error(
            "Facebook returned no usable direct video URL. Check whether the video is public or requires authentication."
        );
    }

    console.log("[Facebook] Extraction successful");

    return {
        title: info.title || "Facebook Video",
        hd: hdFormat?.url || null,
        sd: sdFormat?.url || null,
        download_url: downloadUrl
    };
}

module.exports = { fbkDl };
