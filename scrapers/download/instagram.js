const axios = require('axios');

async function instaDl(url) {
    try {
        if (!url) {
            throw new Error('URL parameter is required');
        }

        // ✅ Using indown.io (en6 endpoint)
        const response = await axios.get(`https://indown.io/en6`, {
            params: { link: url },
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
            },
            timeout: 10000
        });

        if (response.data && response.data.data) {
            const data = response.data.data;
            return {
                title: data.title || 'Instagram Media',
                video_url: data.video || data.url,
                download_url: data.video || data.url,
                thumbnail: data.thumbnail
            };
        }

        throw new Error('Could not fetch media');

    } catch (error) {
        console.error('Instagram Error:', error.message);
        // ✅ Throw error so the dashboard correctly marks it as OFFLINE
        throw new Error(error.message || 'Failed to process Instagram link');
    }
}

module.exports = { instaDl };
