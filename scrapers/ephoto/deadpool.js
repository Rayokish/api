const axios = require('axios');
const cheerio = require('cheerio');

async function deadpoolEffect(text) {
    try {
        const url = 'https://en.ephoto360.com/create-text-effects-in-the-style-of-the-deadpool-logo.html';
        
        const { data } = await axios.get(url, {
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
                'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
                'Accept-Language': 'en-US,en;q=0.5',
                'DNT': '1',
                'Connection': 'keep-alive'
            }
        });
        
        const $ = cheerio.load(data);
        
        let token = $('input[name="_token"]').val() || 
                    $('meta[name="csrf-token"]').attr('content');

        if (!token) throw new Error('Could not find token');

        const formData = new URLSearchParams();
        formData.append('text', text);
        formData.append('submit', '1');
        formData.append('_token', token);

        const response = await axios.post(url, formData.toString(), {
            headers: {
                'Content-Type': 'application/x-www-form-urlencoded',
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
                'Referer': url
            },
            maxRedirects: 5
        });

        const $$ = cheerio.load(response.data);
        
        let imageUrl = $$('.btn-download').attr('href') ||
                      $$('a[download]').attr('href');

        if (!imageUrl) {
            $$('img').each((i, img) => {
                const src = $$(img).attr('src');
                if (src && src.includes('result')) imageUrl = src;
            });
        }

        if (!imageUrl) throw new Error('Could not extract image URL');

        if (!imageUrl.startsWith('http')) {
            imageUrl = 'https://en.ephoto360.com' + imageUrl;
        }

        return imageUrl;

    } catch (error) {
        throw new Error(`Deadpool effect error: ${error.message}`);
    }
}

module.exports = { deadpoolEffect };
