const axios = require('axios');
const cheerio = require('cheerio');

// The base URL for Ephoto360
const BASE_URL = 'https://en.ephoto360.com';

// Helper function to handle the scraping for any effect
async function generateEffect(effectPath, text) {
    try {
        if (!text) throw new Error("Text is required");

        // 1. Fetch the page to get the CSRF token and form details
        const pageUrl = `${BASE_URL}${effectPath}`;
        const pageResponse = await axios.get(pageUrl, {
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
            },
            timeout: 15000
        });

        const $ = cheerio.load(pageResponse.data);

        // Ephoto360 usually uses a form with an ID of 'form'
        const form = $('#form');
        if (!form.length) {
            throw new Error('Could not find the effect form. The URL or effect might be invalid.');
        }

        // Extract the hidden inputs (like CSRF token)
        let formData = new URLSearchParams();
        
        // Add the text parameter
        formData.append('text', text); 
        // Some effects require a second text line
        formData.append('text2', text); 

        // Loop through all hidden inputs in the form and add them
        form.find('input[type="hidden"]').each((i, el) => {
            const name = $(el).attr('name');
            const value = $(el).attr('value');
            if (name) formData.append(name, value);
        });

        // 2. Submit the form to generate the image
        const actionUrl = form.attr('action') 
            ? new URL(form.attr('action'), BASE_URL).href 
            : pageUrl;

        const postResponse = await axios.post(actionUrl, formData.toString(), {
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                'Content-Type': 'application/x-www-form-urlencoded',
                'Referer': pageUrl,
                'Origin': BASE_URL
            },
            timeout: 20000
        });

        // 3. Parse the response to find the generated image URL
        const result$ = cheerio.load(postResponse.data);
        
        // Ephoto usually puts the result in a specific div (like .btn-group or a textarea)
        // Look for the image tag inside the result
        let imageUrl = result$('img.img-responsive').attr('src') || 
                       result$('.text-center img').attr('src') ||
                       result$('textarea').val(); // Sometimes it's in a textarea

        if (!imageUrl) {
            // Fallback: search for any ephoto result URL
            const urlMatch = postResponse.data.match(/https:\/\/en\.ephoto360\.com\/[^"']+\.jpg/);
            if (urlMatch) imageUrl = urlMatch[0];
        }

        if (!imageUrl) {
            throw new Error('Failed to extract the generated image URL.');
        }

        return imageUrl;

    } catch (error) {
        throw new Error(`Ephoto360 Error: ${error.message}`);
    }
}

// ============================================================
// INDIVIDUAL EFFECT FUNCTIONS (Matching your routes/ephoto.js)
// ============================================================

async function deadpoolEffect(text) {
    return generateEffect('/create-text-effects-in-the-style-of-the-deadpool-logo-818.html', text);
}

async function comic3dEffect(text) {
    return generateEffect('/create-online-3d-comic-style-text-effects-817.html', text);
}

async function dragonballEffect(text) {
    return generateEffect('/create-dragon-ball-style-text-effects-online-809.html', text);
}

async function silver3dEffect(text) {
    return generateEffect('/create-glossy-silver-3d-text-effect-online-802.html', text);
}

async function colorfulNeonEffect(text) {
    return generateEffect('/create-colorful-neon-light-text-effects-online-797.html', text);
}

module.exports = {
    deadpoolEffect,
    comic3dEffect,
    dragonballEffect,
    silver3dEffect,
    colorfulNeonEffect
};
