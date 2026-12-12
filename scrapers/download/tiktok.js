const axios = require('axios');

async function tiktokDl(url) {
    try {
        if (!url) throw new Error('URL parameter is required');

        // ✅ Bypassing Cloudflare by mimicking a real browser
        const response = await axios.post('https://www.tikwm.com/api/', 
            new URLSearchParams({
                url: url,
                count: 12,
                cursor: 0,
                web: 1,
                hd: 1
            }),
            {
                headers: {
                    'Content-Type': 'application/x-www-form-urlencoded',
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                    'Accept': 'application/json, text/plain, */*',
                    'Accept-Language': 'en-US,en;q=0.9',
                    'Origin': 'https://www.tikwm.com',
                    'Referer': 'https://www.tikwm.com/'
                },
                timeout: 15000
            }
        );

        if (response.data && response.data.code === 0 && response.data.data) {
            const data = response.data.data;
            return {
                title: data.title || "TikTok Video",
                author: data.author?.unique_id || "Unknown",
                video_url: data.play ? `https://www.tikwm.com${data.play}` : null,
                download_url: data.play ? `https://www.tikwm.com${data.play}` : null,
                thumbnail: data.cover ? `https://www.tikwm.com${data.cover}` : null
            };
        }

        throw new Error(response.data?.msg || 'Failed to extract TikTok media');

    } catch (error) {
        console.error('TikTok Error:', error.message);
        // ✅ Throw error so the dashboard correctly marks it as OFFLINE
        throw new Error(error.message || "Failed to process TikTok link");
    }
}

module.exports = { tiktokDl };
