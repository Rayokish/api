// scrapers/ephoto360.js
const axios = require('axios');
const cheerio = require('cheerio');

// Base function for Ephoto360
async function ephotoScraper(url, formData) {
    try {
        // Get initial page
        const { data } = await axios.get(url);
        const $ = cheerio.load(data);
        
        // Extract token
        const token = $('input[name="_token"]').val();
        
        // Submit form
        const submitUrl = url + '?submit=1';
        const response = await axios.post(submitUrl, 
            new URLSearchParams({ ...formData, _token: token }),
            { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }
        );
        
        // Get result image
        const $$ = cheerio.load(response.data);
        const resultUrl = $$('.btn-download').attr('href');
        
        return resultUrl || 'https://en.ephoto360.com' + $$('img').attr('src');
    } catch (error) {
        throw new Error(`Ephoto360 error: ${error.message}`);
    }
}

async function ephotoTextEffect(text, style = '1') {
    const styles = {
        '1': 'https://en.ephoto360.com/create-3d-glitch-text-effect-online-768.html',
        '2': 'https://en.ephoto360.com/create-a-neon-light-sign-text-effect-online-706.html',
        '3': 'https://en.ephoto360.com/create-3d-text-effect-online-652.html',
        '4': 'https://en.ephoto360.com/golden-text-effect-47.html',
        '5': 'https://en.ephoto360.com/graffiti-text-effect-39.html'
    };
    
    const url = styles[style] || styles['1'];
    return await ephotoScraper(url, { text: text });
}

async function ephotoBirthdayCard(name, age = '') {
    const url = 'https://en.ephoto360.com/create-birthday-cards-online-327.html';
    return await ephotoScraper(url, { text: name, text_2: age || 'Happy Birthday' });
}

// Add more functions for each effect...
