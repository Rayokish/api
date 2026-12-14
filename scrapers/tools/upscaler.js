
'use strict';

const axios = require('axios');

const API_URL = 'https://api.airforce/v1/images/generations';

async function upscaleImage(url, model = 'upscale') {
    try {
        if (!url || typeof url !== 'string') {
            throw new Error('Image URL is required');
        }

        // Validate image URL
        let parsedUrl;

        try {
            parsedUrl = new URL(url);
        } catch {
            throw new Error('Invalid image URL');
        }

        if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
            throw new Error('Only HTTP and HTTPS image URLs are supported');
        }

        const apiKey = process.env.AIRFORCE_API_KEY;

        if (!apiKey) {
            throw new Error('AIRFORCE_API_KEY is not configured');
        }

        const selectedModel =
            model === 'upscale'
                ? (process.env.AIRFORCE_UPSCALE_MODEL || 'qwen-image-edit')
                : model;

        const response = await axios.post(
            API_URL,
            {
                model: selectedModel,
                prompt:
                    'Enhance and upscale the provided image. ' +
                    'Increase resolution and improve sharpness, clarity, ' +
                    'fine details and image quality. Preserve the original ' +
                    'subject, composition, colors, identity and appearance. ' +
                    'Do not add objects, change the background or alter the image.',
                input_images: [
                    { url }
                ],
                n: 1,
                response_format: 'url'
            },
            {
                headers: {
                    Authorization: `Bearer ${apiKey}`,
                    'Content-Type': 'application/json'
                },
                timeout: 120000,
                maxContentLength: 10 * 1024 * 1024,
                maxBodyLength: 10 * 1024 * 1024
            }
        );

        const imageUrl = response.data?.data?.[0]?.url;

        if (!imageUrl) {
            throw new Error(
                response.data?.error?.message ||
                'Upscaler returned no image URL'
            );
        }

        return {
            image_url: imageUrl
        };

    } catch (error) {
        const message =
            error.response?.data?.error?.message ||
            error.response?.data?.message ||
            error.message;

        console.error('[Upscaler] Error:', {
            status: error.response?.status || null,
            message
        });

        throw new Error(`Upscaler Error: ${message}`);
    }
}

module.exports = { upscaleImage };
