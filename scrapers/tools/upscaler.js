const axios = require('axios');

async function upscaleImage(url, model = 'upscale') {
    try {
        if (!url) throw new Error("Image URL is required");

        // Kavel free tier — no API key needed
        const response = await axios.post('https://api.kavel.ai/v1/upscale', {
            image_url: url,
            model: model
        }, {
            headers: {
                'Content-Type': 'application/json',
                'X-Client-Id': 'kish-api-' + Math.random().toString(36).substring(7)
            },
            timeout: 120000
        });

        if (response.data && response.data.url) {
            return {
                image_url: response.data.url,
                model,
                upscaled: true
            };
        }

        throw new Error("Upscale failed — provider returned no image.");
    } catch (error) {
        throw new Error(`Upscaler Error: ${error.message}`);
    }
}

module.exports = { upscaleImage };
