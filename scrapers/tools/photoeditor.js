
const axios = require('axios');

const MODEL = '@cf/black-forest-labs/flux-2-klein-4b';

const MAX_IMAGE_SIZE = 10 * 1024 * 1024;
const IMAGE_TIMEOUT = 30000;
const AI_TIMEOUT = 120000;

function getConfig() {
    const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
    const apiToken = process.env.CLOUDFLARE_API_TOKEN;

    if (!accountId || !apiToken) {
        throw new Error(
            'Missing CLOUDFLARE_ACCOUNT_ID or CLOUDFLARE_API_TOKEN environment variables.'
        );
    }

    return { accountId, apiToken };
}

function validateImageUrl(imageUrl) {
    let parsed;

    try {
        parsed = new URL(imageUrl);
    } catch {
        throw new Error('Invalid image URL.');
    }

    if (!['http:', 'https:'].includes(parsed.protocol)) {
        throw new Error('Only HTTP and HTTPS image URLs are supported.');
    }

    if (parsed.username || parsed.password) {
        throw new Error('Image URLs containing credentials are not allowed.');
    }

    const hostname = parsed.hostname.toLowerCase();

    if (
        hostname === 'localhost' ||
        hostname.endsWith('.localhost') ||
        hostname.endsWith('.local') ||
        hostname === '127.0.0.1' ||
        hostname === '0.0.0.0' ||
        hostname === '::1' ||
        hostname.startsWith('10.') ||
        hostname.startsWith('192.168.') ||
        hostname.startsWith('169.254.') ||
        hostname.startsWith('172.16.') ||
        hostname.startsWith('172.17.') ||
        hostname.startsWith('172.18.') ||
        hostname.startsWith('172.19.') ||
        hostname.startsWith('172.20.') ||
        hostname.startsWith('172.21.') ||
        hostname.startsWith('172.22.') ||
        hostname.startsWith('172.23.') ||
        hostname.startsWith('172.24.') ||
        hostname.startsWith('172.25.') ||
        hostname.startsWith('172.26.') ||
        hostname.startsWith('172.27.') ||
        hostname.startsWith('172.28.') ||
        hostname.startsWith('172.29.') ||
        hostname.startsWith('172.30.') ||
        hostname.startsWith('172.31.')
    ) {
        throw new Error('Private or local image addresses are not allowed.');
    }

    return parsed.toString();
}

async function downloadImage(imageUrl) {
    const safeUrl = validateImageUrl(imageUrl);

    const response = await axios.get(safeUrl, {
        responseType: 'arraybuffer',
        timeout: IMAGE_TIMEOUT,
        maxContentLength: MAX_IMAGE_SIZE,
        maxBodyLength: MAX_IMAGE_SIZE,
        maxRedirects: 3,
        headers: {
            'User-Agent': 'Kish-API/2.0',
            'Accept': 'image/png,image/jpeg,image/webp'
        }
    });

    const contentType = (
        response.headers['content-type'] || ''
    ).split(';')[0].trim().toLowerCase();

    const allowedTypes = [
        'image/jpeg',
        'image/png',
        'image/webp'
    ];

    if (!allowedTypes.includes(contentType)) {
        throw new Error('The supplied URL did not return a supported image.');
    }

    const buffer = Buffer.from(response.data);

    if (!buffer.length || buffer.length > MAX_IMAGE_SIZE) {
        throw new Error('Image is empty or exceeds the 10MB limit.');
    }

    return {
        buffer,
        contentType
    };
}

async function photoEditor(imageUrl, prompt) {
    try {
        if (!imageUrl) {
            throw new Error('Image URL is required.');
        }

        if (!prompt || typeof prompt !== 'string' || !prompt.trim()) {
            throw new Error('Prompt is required.');
        }

        if (prompt.length > 2000) {
            throw new Error('Prompt cannot exceed 2000 characters.');
        }

        const { accountId, apiToken } = getConfig();

        // Download the original image.
        const image = await downloadImage(imageUrl);

        // Cloudflare Workers AI multipart request.
        const form = new FormData();

        form.append('prompt', prompt.trim());
        form.append('width', '1024');
        form.append('height', '1024');

        form.append(
            'input_image_0',
            new Blob([image.buffer], {
                type: image.contentType
            }),
            'input-image'
        );

        const endpoint =
            `https://api.cloudflare.com/client/v4/accounts/` +
            `${encodeURIComponent(accountId)}/ai/run/${MODEL}`;

        const response = await axios.post(endpoint, form, {
            headers: {
                Authorization: `Bearer ${apiToken}`,
                ...Object.fromEntries(form.entries())
            },
            timeout: AI_TIMEOUT,
            maxContentLength: 25 * 1024 * 1024,
            maxBodyLength: 25 * 1024 * 1024,
            validateStatus: () => true
        });

        if (response.status < 200 || response.status >= 300) {
            const message =
                response.data?.errors?.map(e => e.message).join('; ') ||
                response.data?.error ||
                `Cloudflare returned HTTP ${response.status}`;

            throw new Error(message);
        }

        const result = response.data?.result;

        if (response.data?.success === false) {
            const message =
                response.data?.errors?.map(e => e.message).join('; ') ||
                'Cloudflare image editing failed.';

            throw new Error(message);
        }

        // FLUX.2 Klein returns the generated image as base64.
        const base64Image =
            typeof result?.image === 'string'
                ? result.image
                : typeof result === 'string'
                    ? result
                    : null;

        if (!base64Image) {
            throw new Error(
                'Cloudflare returned no image. Check the model response and account limits.'
            );
        }

        const cleanBase64 = base64Image.replace(
            /^data:image\/[a-zA-Z0-9.+-]+;base64,/,
            ''
        );

        if (!/^[A-Za-z0-9+/=\s]+$/.test(cleanBase64)) {
            throw new Error('Cloudflare returned invalid image data.');
        }

        const outputBuffer = Buffer.from(cleanBase64, 'base64');

        if (!outputBuffer.length) {
            throw new Error('Generated image is empty.');
        }

        if (outputBuffer.length > 20 * 1024 * 1024) {
            throw new Error('Generated image exceeds the 20MB output limit.');
        }

        const mimeType = 'image/png';

        // Data URI: returned directly without requiring paid image hosting.
        const outputImage =
            `data:${mimeType};base64,${outputBuffer.toString('base64')}`;

        return {
            image_url: outputImage,
            prompt: prompt.trim(),
            watermarked: false,
            provider: 'Cloudflare Workers AI',
            model: MODEL
        };

    } catch (error) {
        console.error('[Photo Editor] Error:', error.message);

        throw new Error(`Photo Editor Error: ${error.message}`);
    }
}

module.exports = {
    photoEditor
};
