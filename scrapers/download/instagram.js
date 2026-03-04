const axios = require('axios');

async function instaDl(url) {
    try {
        if (!url) {
            throw new Error('URL parameter is required');
        }

        // Using indown.io API
        const response = await axios.get(`https://indown.io/api`, {
            params: { link: url },
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
            },
            timeout: 10000
        });

        if (response.data && response.data.data) {
            const data = response.data.data;
            return {
                success: true,
                video_url: data.video || data.url,
                thumbnail: data.thumbnail,
                title: data.title || 'Instagram Media'
            };
        }

        throw new Error('Could not fetch media');

    } catch (error) {
        console.error('Instagram Error:', error.message);
        return {
            success: false,
            error: error.message
        };
    }
}

module.exports = { instaDl };
