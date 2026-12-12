const axios = require('axios');

async function tiktokDl(url) {
    try {
        if (!url) {
            throw new Error('URL parameter is required');
        }

        // ✅ Updated TikWM API endpoint (GET request)
        const response = await axios.get(`https://www.tikwm.com/api/?url=${encodeURIComponent(url)}&hd=1`, {
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36',
                'Accept': 'application/json'
            },
            timeout: 15000
        });

        // Check if the API returned a successful status code
        if (response.data && response.data.code === 0 && response.data.data) {
            const data = response.data.data;
            
            return {
                title: data.title || "TikTok Video",
                author: data.author?.unique_id || "Unknown",
                video_url: data.play || data.hdplay || data.wmplay,
                audio_url: data.music,
                thumbnail: data.cover,
                download_url: data.play || data.hdplay || data.wmplay
            };
        }

        // If it fails, throw an error so the dashboard turns RED
        throw new Error(response.data?.msg || 'Failed to extract TikTok media');

    } catch (error) {
        console.error('TikTok Error:', error.message);
        // Throw error so routes/downloader.js catches it and returns 500
        throw new Error(error.message || "Failed to process TikTok link");
    }
}

module.exports = { tiktokDl };
