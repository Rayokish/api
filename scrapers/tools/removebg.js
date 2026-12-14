const axios = require('axios');

async function removeBg(url) {
    try {
        if (!url) throw new Error("Image URL is required");

        // Using a free public background remover API
        const response = await axios.get(`https://api.airforce/removebg`, {
            params: { image: url },
            timeout: 30000
        });

        if (response.data && response.data.image) {
            return { image_url: response.data.image };
        }

        throw new Error("Failed to remove background. API returned no image.");
    } catch (error) {
        throw new Error(`Remove BG Error: ${error.message}`);
    }
}

module.exports = { removeBg };
