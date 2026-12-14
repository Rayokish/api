const axios = require('axios');

async function ocr(url) {
    try {
        if (!url) throw new Error("Image URL is required");

        // hardparse — free, keyless, 100 req/day per IP
        const response = await axios.post('https://api.hardparse.dev/parse', {
            url: url
        }, {
            headers: { 'Content-Type': 'application/json' },
            timeout: 60000
        });

        if (response.data && response.data.markdown) {
            return {
                text: response.data.markdown,
                pages: response.data.page_count || 1,
                remaining: response.data.remaining || null
            };
        }
        throw new Error("OCR failed to extract text.");
    } catch (error) {
        if (error.response && error.response.status === 429) {
            throw new Error("OCR daily limit reached (100/day). Try again tomorrow.");
        }
        throw new Error(`OCR Error: ${error.message}`);
    }
}

module.exports = { ocr };
