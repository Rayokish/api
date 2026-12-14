const axios = require('axios');

async function httpHeaders(url) {
    try {
        if (!url) throw new Error("URL is required");

        const response = await axios.get(url, {
            timeout: 15000,
            validateStatus: () => true
        });

        return {
            url,
            status: response.status,
            headers: response.headers
        };
    } catch (error) {
        throw new Error(`HTTP Headers Error: ${error.message}`);
    }
}

module.exports = { httpHeaders };
