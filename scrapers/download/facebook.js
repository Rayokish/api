const axios = require('axios');

async function fbkDl(facebookUrl) {
    try {
    if (!facebookUrl) {
            throw new Error('url parameter is required');
        }

        const targetUrl = `https://tooly.chative.io/facebook/video?url=${encodeURIComponent(facebookUrl)}`;

        const headers = {
            'authority': 'tooly.chative.io',
            'accept': '*/*',
            'accept-encoding': 'gzip, deflate, br, zstd',
            'accept-language': 'en-US,en;q=0.9,zh-CN;q=0.8,zh;q=0.7',
            'origin': 'https://chative.io',
            'priority': 'u=1, i',
            'referer': 'https://chative.io/',
            'sec-ch-ua': '"Chromium";v="136", "Google Chrome";v="136", "Not.A/Brand";v="99"',
            'sec-ch-ua-mobile': '?0',
            'sec-ch-ua-platform': '"Windows"',
            'sec-fetch-dest': 'empty',
            'sec-fetch-mode': 'cors',
            'sec-fetch-site': 'same-site',
            'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36'
        };

        const response = await axios.get(targetUrl, {
            headers: headers
        });

        return response.data;

    } catch (error) {
        console.error('Error:', error.message);
        return {
            success: false,
            message: 'Failed to fetch video data',
            error: error.message
        };
    }
};


module.exports = { fbkDl };
