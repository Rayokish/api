const axios = require('axios');
const cheerio = require('cheerio');

async function fbkDl(url) {
    try {
        if (!url) {
            throw new Error('URL parameter is required');
        }

        // Using fdown.net
        const response = await axios.get(`https://fdown.net/download.php`, {
            params: { url: url },
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
            },
            timeout: 10000
        });

        const $ = cheerio.load(response.data);
        
        // Find video URL
        let videoUrl = null;
        $('a').each((i, el) => {
            const href = $(el).attr('href');
            if (href && href.includes('.mp4')) {
                videoUrl = href;
                return false;
            }
        });

        if (!videoUrl) {
            throw new Error('Could not extract video URL');
        }

        return {
            success: true,
            video_url: videoUrl,
            title: $('h3').text() || 'Facebook Video'
        };

    } catch (error) {
        console.error('Facebook Error:', error.message);
        return {
            success: false,
            error: error.message
        };
    }
}

module.exports = { fbkDl };
