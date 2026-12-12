const axios = require('axios');
const cheerio = require('cheerio');

async function twtDl(url) {
    try {
        if (!url) {
            throw new Error('URL parameter is required');
        }

        const { data } = await axios.get(
            `https://twitsave.com/info?url=${encodeURIComponent(url)}`,
            {
                headers: {
                    'User-Agent':
                        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36'
                },
                timeout: 15000
            }
        );

        const $ = cheerio.load(data);

        const title = $('div.leading-tight').text().trim();

        const thumbnail = $('div.relative img').attr('src');

        const video_urls = [];

        $('a[href*="download"]').each((i, el) => {
            const link = $(el).attr('href');
            if (link && link.startsWith('http')) {
                video_urls.push(link);
            }
        });

        if (video_urls.length === 0) {
            throw new Error('No media found');
        }

        return {
            success: true,
            title,
            thumbnail,
            video_urls
        };

    } catch (error) {

        console.error('Twitter Error:', error.message);

        return {
            success: false,
            error: error.message
        };
    }
}

module.exports = { twtDl };
