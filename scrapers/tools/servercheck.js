const axios = require('axios');

async function serverCheck(url) {
    try {
        if (!url) throw new Error("URL is required");

        const start = Date.now();
        const response = await axios.get(url, {
            timeout: 15000,
            validateStatus: () => true
        });
        const responseTime = Date.now() - start;

        return {
            url,
            status: response.status,
            online: response.status >= 200 && response.status < 400,
            responseTime: `${responseTime}ms`,
            server: response.headers.server || 'Unknown',
            poweredBy: response.headers['x-powered-by'] || 'Unknown'
        };
    } catch (error) {
        return {
            url,
            online: false,
            error: error.message
        };
    }
}

module.exports = { serverCheck };
