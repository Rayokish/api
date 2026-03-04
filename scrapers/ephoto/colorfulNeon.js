const axios = require('axios');
const cheerio = require('cheerio');

async function colorfulNeonEffect(text) {
    try {
        const url = 'https://en.ephoto360.com/create-colorful-neon-light-text-effects-online-797.html';
        
        // Get the page
        const { data } = await axios.get(url, {
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
                'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
                'Accept-Language': 'en-US,en;q=0.5',
                'Connection': 'keep-alive',
                'Upgrade-Insecure-Requests': '1'
            }
        });
        
        const $ = cheerio.load(data);
        
        // Find the token - Ephoto360 usually uses _token
        let token = $('input[name="_token"]').val();
        
        // If not found, try alternative selectors
        if (!token) {
            token = $('input[name="token"]').val();
        }
        if (!token) {
            token = $('meta[name="csrf-token"]').attr('content');
        }
        
        if (!token) {
            throw new Error('Could not find token - the page structure may have changed');
        }

        // Prepare form data
        const formData = new URLSearchParams();
        formData.append('text', text);
        formData.append('submit', '1');
        formData.append('_token', token);

        // Submit the form
        const response = await axios.post(url, formData.toString(), {
            headers: {
                'Content-Type': 'application/x-www-form-urlencoded',
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
                'Referer': url,
                'Origin': 'https://en.ephoto360.com'
            },
            maxRedirects: 5
        });

        const $$ = cheerio.load(response.data);
        
        // Look for the download button or result image
        let imageUrl = $$('.btn-download').attr('href');
        
        if (!imageUrl) {
            // Try to find any image that might be the result
            $$('img').each((i, img) => {
                const src = $$(img).attr('src');
                if (src && (src.includes('result') || src.includes('effect'))) {
                    imageUrl = src;
                    return false;
                }
            });
        }

        if (!imageUrl) {
            throw new Error('Could not extract image URL');
        }

        // Make sure URL is absolute
        if (!imageUrl.startsWith('http')) {
            imageUrl = 'https://en.ephoto360.com' + imageUrl;
        }

        return imageUrl;

    } catch (error) {
        console.error('Colorful Neon error:', error.message);
        throw new Error(`Colorful Neon effect error: ${error.message}`);
    }
}

module.exports = { colorfulNeonEffect };
