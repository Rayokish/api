const axios = require('axios');
const cheerio = require('cheerio');

async function glitchEffect(text) {
    try {
        const url = 'https://en.ephoto360.com/create-3d-glitch-text-effect-online-768.html';
        
        // Get initial page with token
        const { data } = await axios.get(url, {
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
            }
        });
        
        const $ = cheerio.load(data);
        const token = $('input[name="_token"]').val();
        
        if (!token) {
            throw new Error('Could not find token');
        }

        // Submit form
        const submitUrl = url.replace(/\?.*$/, '') + '?submit=1';
        const postData = new URLSearchParams({
            text: text,
            _token: token
        });

        const response = await axios.post(submitUrl, postData.toString(), {
            headers: {
                'Content-Type': 'application/x-www-form-urlencoded',
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
                'Referer': url
            }
        });

        // Get result image
        const $$ = cheerio.load(response.data);
        let imageUrl = $$('.btn-download').attr('href');
        
        if (!imageUrl) {
            imageUrl = $$('img').attr('src');
            if (imageUrl && !imageUrl.startsWith('http')) {
                imageUrl = 'https://en.ephoto360.com' + imageUrl;
            }
        }

        if (!imageUrl) {
            throw new Error('Could not extract image URL');
        }

        return imageUrl;

    } catch (error) {
        throw new Error(`Glitch effect error: ${error.message}`);
    }
}

module.exports = { glitchEffect };
