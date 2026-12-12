const axios = require('axios');

async function tiktokDl(url) {
    try {
        if (!url) {
            throw new Error('URL parameter is required');
        }

        // Using TikWM API (reliable)
        const response = await axios.post('https://www.tikwm.com/api/', 
            new URLSearchParams({ url: url, hd: 1 }),
            {
                headers: {
                    'Content-Type': 'application/x-www-form-urlencoded',
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
                },
                timeout: 10000
            }
        );

        if (response.data && response.data.data) {
            const data = response.data.data;
            return {
                success: true,
                video_url: data.play || data.hdplay,
                audio_url: data.music,
                thumbnail: data.cover,
                title: data.title,
                username: data.author?.unique_id || 'Unknown'
            };
        }

        throw new Error('Invalid response from service');

    } catch (error) {
        console.error('TikTok Error:', error.message);
        return {
            success: false,
            error: error.message
        };
    }
}

module.exports = { tiktokDl };
