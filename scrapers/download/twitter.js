const axios = require('axios');

async function twtDl(twitterUrl) {
    try {
        if (!twitterUrl) {
            throw new Error('URL parameter is required');
        }

        // Using working Twitter/X downloader
        const response = await axios.get(`https://twitsave.com/info?url=${encodeURIComponent(twitterUrl)}`, {
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
                'Accept': 'application/json'
            },
            timeout: 15000
        });

        if (response.data && response.data.media) {
            const media = response.data.media;
            const videoUrls = media.filter(m => m.type === 'video').map(m => m.url);
            const audioUrls = media.filter(m => m.type === 'audio').map(m => m.url);

            return {
                success: true,
                title: response.data.title || 'Twitter Video',
                thumbnail: response.data.thumbnail,
                video_urls: videoUrls,
                audio_urls: audioUrls,
                service: 'twitsave.com'
            };
        }

        throw new Error('No media found');

    } catch (error) {
        console.error('Twitter Error:', error);
        return {
            success: false,
            error: 'Failed to fetch Twitter video info',
            details: error.message,
            service: 'twitsave.com'
        };
    }
}

module.exports = { twtDl };
