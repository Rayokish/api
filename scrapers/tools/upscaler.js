const axios = require('axios');

async function upscaleImage(url, model = 'upscale') {
    try {
        if (!url) throw new Error("Image URL is required");

        // Using an open-source AI upscaler
        const response = await axios.get(`https://api.airforce/imagine`, {
            params: {
                prompt: `enhance, upscale, high resolution, 4k: ${url}`,
                model: 'flux'
            },
            timeout: 60000
        });

        if (response.data && response.data.image) {
            return { image_url: response.data.image };
        }

        throw new Error("Upscale failed. API returned no image.");
    } catch (error) {
        throw new Error(`Upscaler Error: ${error.message}`);
    }
}

module.exports = { upscaleImage };
