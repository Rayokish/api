const axios = require('axios');

async function photoEditor(url, prompt) {
    try {
        if (!url) throw new Error("Image URL is required");
        if (!prompt) throw new Error("Prompt is required");

        // Kavel free tier — no API key, no account
        const response = await axios.post('https://api.kavel.ai/v1/edit', {
            image_url: url,
            prompt: prompt,
            aspect_ratio: "1:1"
        }, {
            headers: {
                'Content-Type': 'application/json',
                'X-Client-Id': 'kish-api-' + Math.random().toString(36).substring(7)
            },
            timeout: 120000 // free tier queues 25-80s
        });

        if (response.data && response.data.url) {
            return {
                image_url: response.data.url,
                prompt,
                watermarked: response.data.watermarked || true
            };
        }
        throw new Error("Photo edit failed — Kavel returned no image.");
    } catch (error) {
        throw new Error(`Photo Editor Error: ${error.message}`);
    }
}

module.exports = { photoEditor };
