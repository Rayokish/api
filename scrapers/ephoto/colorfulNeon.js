
const axios = require("axios");
const cheerio = require("cheerio");

const BASE = "https://en.ephoto360.com";
const PAGE =
    `${BASE}/create-colorful-neon-light-text-effects-online-797.html`;

async function colorfulNeonEffect(text) {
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
                "text/html,application/xhtml+xml,application/json,*/*",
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

        for (const item of setCookie) {
            const pair = item.split(";")[0];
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
        const page = await client.get(PAGE);
        const $ = cheerio.load(page.data);

        // STEP 2: Find the effect form
        let selectedForm = null;

        $("form").each((_, element) => {
            const form = $(element);

            if (
                form.find('input[name="text[]"]').length ||
                form.find('input[name="text"]').length
            ) {
                selectedForm = element;
                return false;
            }
        });

        if (!selectedForm) {
            throw new Error("Effect form not found. Page structure may have changed.");
        }

        const form = $(selectedForm);
        const action = new URL(
            form.attr("action") || "/effect/create-image",
            PAGE
        ).href;

        const method = (form.attr("method") || "POST").toUpperCase();

        // STEP 3: Extract all form fields
        const data = new URLSearchParams();

        form.find("input, select, textarea").each((_, element) => {
            const field = $(element);
            const name = field.attr("name");
            const type = (field.attr("type") || "").toLowerCase();

            if (!name || type === "file" || type === "submit") return;
            if (["checkbox", "radio"].includes(type) && !field.is(":checked")) return;

            let value = field.val();

            if (value !== undefined && value !== null) {
                data.append(name, String(value));
            }
        });

        // Replace the effect's text field with user input
        const textFields = ["text[]", "text"];

        let textField = textFields.find(name =>
            form.find(`[name="${name}"]`).length > 0
        );

        if (!textField) {
            throw new Error("Text input field not found");
        }

        data.delete(textField);
        data.append(textField, String(text).trim());

        // Include the submit value if required
        if (!data.has("submit")) {
            data.append("submit", "GO");
        }

        // STEP 4: Submit generation request
        const create = await client.request({
            method,
            url: action,
            data: method === "GET" ? undefined : data.toString(),
            params: method === "GET" ? data : undefined,
            headers: {
                "Content-Type": "application/x-www-form-urlencoded",
                "Origin": BASE,
                "Referer": PAGE,
                "X-Requested-With": "XMLHttpRequest"
            }
        });

        // STEP 5: Process response
        let html = "";
        let image = "";

        if (typeof create.data === "object" && create.data !== null) {
            const result = create.data;

            image =
                result.fullsize_image ||
                result.image ||
                result.imageUrl ||
                result.url ||
                "";

            if (!image && result.success === false) {
                throw new Error(
                    result.message || "Ephoto360 rejected image generation"
                );
            }

            if (!image && result.html) {
                html = result.html;
            }
        } else {
            html = String(create.data);
        }

        // STEP 6: Follow result page if necessary
        if (!image) {
            const resultUrl =
                create.request?.responseURL ||
                create.headers.location;

            if (resultUrl) {
                const target = new URL(resultUrl, action).href;

                const resultPage = await client.get(target, {
                    headers: { Referer: PAGE }
                });

                html = resultPage.data;
            }
        }

        // STEP 7: Extract generated image
        if (!image && html) {
            const $$ = cheerio.load(html);

            const selectors = [
                "#result img",
                ".result img",
                ".card-body img",
                ".download-button",
                "img#image",
                "img"
            ];

            for (const selector of selectors) {
                const element = $$(selector).first();

                image =
                    element.attr("src") ||
                    element.attr("data-src") ||
                    element.attr("href") ||
                    "";

                if (image) break;
            }
        }

        if (!image) {
            throw new Error(
                "Generated image not found. Provider response: " +
                (html ? html.substring(0, 400) : JSON.stringify(create.data).substring(0, 400))
            );
        }

        const imageUrl = new URL(image, BASE).href;

        if (!/^https?:$/.test(new URL(imageUrl).protocol)) {
            throw new Error("Invalid generated image URL");
        }

        return imageUrl;

    } catch (error) {
        console.error("[Ephoto360]", error.message);

        throw new Error(
            "Ephoto360 Error: " + error.message
        );
    }
}

module.exports = { colorfulNeonEffect };
