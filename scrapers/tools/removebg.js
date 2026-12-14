
'use strict';

const axios = require('axios');
const FormData = require('form-data');

async function removeBg(url) {
    try {
        if (!url) {
            throw new Error('Image URL is required');
        }

        const apiKey = process.env.CLEARBACKDROP_API_KEY;

        if (!apiKey) {
            throw new Error('CLEARBACKDROP_API_KEY is missing');
        }

        // Download the original image.
        const imageResponse = await axios.get(url, {
            responseType: 'arraybuffer',
            timeout: 30000,
            maxContentLength: 15 * 1024 * 1024,
            maxBodyLength: 15 * 1024 * 1024,
            headers: {
                'User-Agent': 'Mozilla/5.0 KishAPI/2.0'
            }
        });

        const imageBuffer = Buffer.from(imageResponse.data);
        const contentType =
            imageResponse.headers['content-type'] || 'image/jpeg';

        if (!contentType.startsWith('image/')) {
            throw new Error('URL did not return a valid image');
        }

        // Upload to ClearBackdrop.
        const form = new FormData();

        form.append('image', imageBuffer, {
            filename: 'image.jpg',
            contentType
        });

        const response = await axios.post(
            'https://clearbackdrop.com/api/v1/remove-background?response=json',
            form,
            {
                headers: {
                    ...form.getHeaders(),
                    'X-API-Key': apiKey,
                    Accept: 'application/json'
                },
                timeout: 90000,
                maxBodyLength: 20 * 1024 * 1024
            }
        );

        const resultUrl = response.data?.result_url;

        if (!response.data?.success || !resultUrl) {
            throw new Error(
                response.data?.message || 'No processed image URL returned'
            );
        }

        return {
            image_url: resultUrl
        };

    } catch (error) {
        const message =
            error.response?.data?.message ||
            error.response?.data?.error ||
            error.message;

        throw new Error(`Remove BG Error: ${message}`);
    }
}

module.exports = { removeBg };
