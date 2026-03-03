const axios = require('axios');

async function tiktokDl(tiktokUrl) {
    try {
        if (!tiktokUrl) {
            throw new Error('URL parameter is required');
        }

        // Using TikWM API (reliable)
        const response = await axios.post('https://www.tikwm.com/api/', 
            new URLSearchParams({ url: tiktokUrl, count: 12, cursor: 0, web: 1, hd: 1 }),
            {
                headers: {
                    'Content-Type': 'application/x-www-form-urlencoded',
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
                },
                timeout: 15000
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
                username: data.author?.unique_id || 'Unknown',
                service: 'tikwm.com'
            };
        }

        throw new Error('Invalid response from service');

    } catch (error) {
        console.error('TikTok Error:', error);
        return {
            success: false,
            error: error.message,
            service: 'tikwm.com'
        };
    }
}

module.exports = { tiktokDl };
