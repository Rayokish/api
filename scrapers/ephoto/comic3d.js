const axios = require('axios');
const cheerio = require('cheerio');

async function comic3dEffect(text) {
    try {
        // ✅ Using the correct URL with the numbers at the end
        const url = 'https://en.ephoto360.com/create-online-3d-comic-style-text-effects-817.html';
        
        const { data } = await axios.get(url, {
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
            }
        });
        
        const $ = cheerio.load(data);
        
        // Try to find the CSRF token
        let token = $('input[name="_token"]').val() || $('input[name="token"]').val();

        if (!token) throw new Error('Could not find token on the page');

        const formData = new URLSearchParams();
        formData.append('text', text);
        formData.append('submit', '1');
        formData.append('_token', token);

        const response = await axios.post(url, formData.toString(), {
            headers: {
                'Content-Type': 'application/x-www-form-urlencoded',
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
                'Referer': url
            }
        });

        const $$ = cheerio.load(response.data);
        
        // Ephoto sometimes puts the link in .btn-download or a generic download button
        let imageUrl = $$('.btn-download').attr('href') || $$('a[href*=".jpg"]').attr('href');

        if (!imageUrl) throw new Error('Could not extract image URL from the response');

        if (!imageUrl.startsWith('http')) {
            imageUrl = 'https://en.ephoto360.com' + imageUrl;
        }

        return imageUrl;

    } catch (error) {
        throw new Error(`3D Comic effect error: ${error.message}`);
    }
}

module.exports = { comic3dEffect };
