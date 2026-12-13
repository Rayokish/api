
const axios = require("axios");
const cheerio = require("cheerio");

const BASE = "https://en.ephoto360.com";
const PAGE = `${BASE}/create-text-effects-in-the-style-of-the-deadpool-logo-818.html`;

async function deadpoolEffect(text) {
    if (!text || !String(text).trim()) {
        throw new Error("Text is required");
    }

    const cookies = new Map();

    const client = axios.create({
        timeout: 45000,
        maxRedirects: 5,
        headers: {
            "User-Agent":
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
            "Accept":
                "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
            "Accept-Language": "en-US,en;q=0.9",
            "Connection": "keep-alive"
        }
    });

    client.interceptors.request.use(config => {
        if (cookies.size) {
            config.headers.Cookie = [...cookies.entries()]
                .map(([key, value]) => `${key}=${value}`)
                .join("; ");
        }

        return config;
    });

    client.interceptors.response.use(response => {
        const setCookie = response.headers["set-cookie"] || [];

        for (const cookie of setCookie) {
            const pair = cookie.split(";")[0];
            const index = pair.indexOf("=");

            if (index > 0) {
                cookies.set(
                    pair.substring(0, index).trim(),
                    pair.substring(index + 1).trim()
                );
            }
        }

        return response;
    });

    try {
        // STEP 1: Load effect page
        console.log("[Deadpool] Loading effect page...");

        const page = await client.get(PAGE);
        const $ = cheerio.load(page.data);

        // STEP 2: Find the correct generation form
        let selectedForm = null;

        $("form").each((_, element) => {
            const form = $(element);

            if (
                form.find('input[name="text"]').length ||
                form.find('input[name="text[]"]').length
            ) {
                selectedForm = element;
                return false;
            }
        });

        if (!selectedForm) {
            throw new Error("Deadpool generation form not found");
        }

        const form = $(selectedForm);

        const action = new URL(
            form.attr("action") || PAGE,
            PAGE
        ).href;

        const method = (
            form.attr("method") || "POST"
        ).toUpperCase();

        // STEP 3: Collect original form fields
        const formData = new URLSearchParams();

        form.find("input, select, textarea").each((_, element) => {
            const field = $(element);

            const name = field.attr("name");
            const type = (field.attr("type") || "").toLowerCase();

            if (!name || type === "file" || type === "submit") {
                return;
            }

            if (
                ["checkbox", "radio"].includes(type) &&
                !field.is(":checked")
            ) {
                return;
            }

            const value = field.val();

            if (value !== undefined && value !== null) {
                formData.append(name, String(value));
            }
        });

        // STEP 4: Identify both text inputs
        const textInputs = [];

        form.find('input[name="text"], input[name="text[]"]').each((_, element) => {
            const field = $(element);

            textInputs.push({
                name: field.attr("name"),
                value: field.val() || ""
            });
        });

        if (!textInputs.length) {
            throw new Error("Deadpool text inputs not found");
        }

        // Replace the text fields with the supplied text.
        // The first and second fields receive the same supplied text.
        for (const input of textInputs) {
            formData.delete(input.name);
        }

        for (const input of textInputs) {
            formData.append(input.name, String(text).trim());
        }

        // Preserve other hidden fields, including CSRF token.
        console.log("[Deadpool] Form action:", action);
        console.log("[Deadpool] Text inputs:", textInputs.length);

        // STEP 5: Submit generation request
        const result = await client.request({
            method,
            url: action,
            data: method === "GET" ? undefined : formData.toString(),
            params: method === "GET" ? formData : undefined,
            headers: {
                "Content-Type": "application/x-www-form-urlencoded",
                "Origin": BASE,
                "Referer": PAGE,
                "X-Requested-With": "XMLHttpRequest"
            }
        });

        // STEP 6: Process response
        let html = "";
        let imageUrl = "";

        if (typeof result.data === "object" && result.data !== null) {
            const json = result.data;

            imageUrl =
                json.fullsize_image ||
                json.image ||
                json.imageUrl ||
                json.url ||
                json.data?.image ||
                json.data?.url ||
                "";

            html = json.html || "";

            if (!imageUrl && !html) {
                throw new Error(
                    "Generation response: " +
                    JSON.stringify(json).substring(0, 1200)
                );
            }
        } else {
            html = String(result.data);
        }

        // STEP 7: Follow redirect if needed
        if (!imageUrl && !html.trim()) {
            const redirect =
                result.headers.location ||
                result.request?.responseURL;

            if (redirect) {
                const resultPage = await client.get(
                    new URL(redirect, action).href,
                    {
                        headers: {
                            Referer: PAGE
                        }
                    }
                );

                html = resultPage.data;
            }
        }

        // STEP 8: Extract image from HTML
        if (!imageUrl && html) {
            const $$ = cheerio.load(html);

            const selectors = [
                ".btn-download",
                "a[download]",
                "#result img",
                ".result img",
                ".card-body img",
                "img#image"
            ];

            for (const selector of selectors) {
                const element = $$(selector).first();

                imageUrl =
                    element.attr("href") ||
                    element.attr("src") ||
                    element.attr("data-src") ||
                    element.attr("data-original") ||
                    "";

                if (imageUrl) break;
            }
        }

        // STEP 9: Validate final URL
        if (!imageUrl) {
            throw new Error("Generated image URL not found");
        }

        imageUrl = new URL(imageUrl, BASE).href;

        if (!["http:", "https:"].includes(new URL(imageUrl).protocol)) {
            throw new Error("Invalid image URL");
        }

        console.log("[Deadpool] Image extracted successfully");

        return imageUrl;

    } catch (error) {
        console.error("[Deadpool] Error:", error.message);

        throw new Error(
            `Deadpool effect error: ${error.message}`
        );
    }
}

module.exports = { deadpoolEffect };
