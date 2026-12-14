const axios = require('axios');

async function carbon(code, theme = 'one-dark-pro') {
    try {
        if (!code) throw new Error("Code is required");

        // Ray — free API, 60 req/min, no auth
        const response = await axios.post('https://ray.tinte.dev/api/v1/screenshot', {
            code: code,
            language: 'javascript',
            theme: theme,
            format: 'png'
        }, {
            headers: { 'Content-Type': 'application/json' },
            timeout: 30000
        });

        if (response.data && response.data.screenshot) {
            return {
                image_url: response.data.screenshot,
                theme
            };
        }
        throw new Error("Carbon image generation failed.");
    } catch (error) {
        throw new Error(`Carbon Error: ${error.message}`);
    }
}

module.exports = { carbon };
