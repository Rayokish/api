const axios = require('axios');

async function twtDl(url) {
    try {
        if (!url) {
            throw new Error('URL parameter is required');
        }

        // Using twitsave.com
        const response = await axios.get(`https://twitsave.com/info?url=${encodeURIComponent(url)}`, {
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
            },
            timeout: 10000
        });

        if (response.data && response.data.media) {
            const media = response.data.media;
            const videoUrls = media.filter(m => m.type === 'video').map(m => m.url);

            return {
                success: true,
                title: response.data.title || 'Twitter Video',
                thumbnail: response.data.thumbnail,
                video_urls: videoUrls
            };
        }

        throw new Error('No media found');

    } catch (error) {
        console.error('Twitter Error:', error.message);
        return {
            success: false,
            error: error.message
        };
    }
}

module.exports = { twtDl };
