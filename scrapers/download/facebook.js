
const axios = require("axios");
const cheerio = require("cheerio");

const BASE_URL = "https://fdown.net";
const DOWNLOAD_URL = `${BASE_URL}/download.php`;

const sleep = (ms) =>
    new Promise(resolve => setTimeout(resolve, ms));

const USER_AGENT =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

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

    if (
        !["http:", "https:"].includes(parsed.protocol) ||
        !allowed
    ) {
        throw new Error("Please provide a valid Facebook video URL");
    }

    return parsed.href;
}

function decodeLink(link) {
    if (!link) return null;

    try {
        const decoded = cheerio.load("<div></div>")("div");
        decoded.html(link);

        const value = decoded.text().trim();
        const parsed = new URL(value, BASE_URL);

        if (!["https:", "http:"].includes(parsed.protocol)) {
            return null;
        }

        return parsed.href;
    } catch {
        return null;
    }
}

function extractLinks(html) {
    const $ = cheerio.load(html);

    const hd =
        $("#hdlink").attr("href") ||
        $("#btn_download_hd").attr("href") ||
        null;

    const sd =
        $("#sdlink").attr("href") ||
        $("#btn_download_sd").attr("href") ||
        null;

    return {
        hd: decodeLink(hd),
        sd: decodeLink(sd)
    };
}

async function fbkDl(facebookUrl) {
    if (!facebookUrl) {
        throw new Error("url parameter is required");
    }

    const videoUrl = validateFacebookUrl(facebookUrl);

    const postData = new URLSearchParams({
        URLz: videoUrl
    }).toString();

    const config = {
        headers: {
            "User-Agent": USER_AGENT,
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            "Content-Type": "application/x-www-form-urlencoded",
            "Origin": BASE_URL,
            "Referer": `${BASE_URL}/`,
            "Accept-Language": "en-US,en;q=0.9"
        },
        timeout: 25000,
        maxRedirects: 5,
        responseType: "text",
        validateStatus: status => status >= 200 && status < 400
    };

    let lastError;

    for (let attempt = 1; attempt <= 3; attempt++) {
        try {
            console.log(
                `[Facebook] Request attempt ${attempt}/3`
            );

            const response = await axios.post(
                DOWNLOAD_URL,
                postData,
                config
            );

            const html = response.data;

            if (typeof html !== "string" || !html.length) {
                throw new Error("FDOWN returned an empty response");
            }

            if (
                /Just a moment|Checking your browser|cf-chl-/i.test(html)
            ) {
                throw new Error(
                    "FDOWN anti-bot protection blocked the request"
                );
            }

            const { hd, sd } = extractLinks(html);

            if (!hd && !sd) {
                throw new Error(
                    "No video links found. The video may be private or FDOWN may have changed its response format."
                );
            }

            console.log("[Facebook] Video links extracted successfully");

            return {
                title: "Facebook Video",
                hd: hd || null,
                sd: sd || null,
                download_url: hd || sd
            };

        } catch (error) {
            lastError = error;

            const code = error.code;
            const status = error.response?.status;

            const retryable =
                [
                    "EAI_AGAIN",
                    "ENOTFOUND",
                    "ECONNRESET",
                    "ETIMEDOUT",
                    "ECONNREFUSED"
                ].includes(code) ||
                status === 429 ||
                (status >= 500 && status <= 599);

            console.error(
                `[Facebook] Attempt ${attempt} failed:`,
                code || status || error.message
            );

            if (!retryable || attempt === 3) {
                break;
            }

            await sleep(attempt * 2000);
        }
    }

    if (lastError?.code === "EAI_AGAIN") {
        throw new Error("FDOWN DNS resolution failed. Try again later.");
    }

    if (lastError?.response?.status === 403) {
        throw new Error("FDOWN blocked the request (HTTP 403).");
    }

    if (lastError?.response?.status === 429) {
        throw new Error("FDOWN rate limit reached.");
    }

    throw new Error(
        lastError?.message || "Facebook video download failed"
    );
}

module.exports = { fbkDl };
