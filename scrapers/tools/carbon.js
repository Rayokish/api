
const axios = require('axios');

const API_URL = 'https://ray.tinte.dev/api/v1/screenshot';

async function carbon(code, theme = 'one-dark-pro') {
    try {
        if (!code || typeof code !== 'string' || !code.trim()) {
            throw new Error('Code is required.');
        }

        if (code.length > 10000) {
            throw new Error('Code cannot exceed 10,000 characters.');
        }

        if (typeof theme !== 'string' || !theme.trim()) {
            theme = 'one-hunter';
        }

        const response = await axios.post(
            API_URL,
            {
                code: code,
                language: 'javascript',
                theme: theme,
                format: 'png'
            },
            {
                headers: {
                    'Content-Type': 'application/json',
                    'Accept': 'image/png'
                },
                responseType: 'arraybuffer',
                timeout: 60000,
                maxContentLength: 15 * 1024 * 1024,
                maxBodyLength: 15 * 1024 * 1024,
                validateStatus: () => true
            }
        );

        // Convert response to Buffer.
        const buffer = Buffer.from(response.data || []);

        // Handle HTTP errors.
        if (response.status < 200 || response.status >= 300) {
            let errorMessage = `Ray API returned HTTP ${response.status}`;

            try {
                const errorData = JSON.parse(buffer.toString('utf8'));

                errorMessage =
                    errorData.error ||
                    errorData.message ||
                    errorData.detail ||
                    errorMessage;
            } catch {
                if (buffer.length > 0) {
                    errorMessage = buffer.toString('utf8').slice(0, 500);
                }
            }

            throw new Error(errorMessage);
        }

        // Confirm that Ray returned an actual PNG.
        const contentType = (
            response.headers['content-type'] || ''
        ).toLowerCase();

        const isPng =
            contentType.includes('image/png') ||
            (
                buffer.length >= 8 &&
                buffer.subarray(0, 8).equals(
                    Buffer.from([
                        0x89, 0x50, 0x4E, 0x47,
                        0x0D, 0x0A, 0x1A, 0x0A
                    ])
                )
            );

        if (!isPng) {
            let message = 'Ray did not return a valid PNG image.';

            try {
                const errorData = JSON.parse(buffer.toString('utf8'));
                message =
                    errorData.error ||
                    errorData.message ||
                    message;
            } catch {
                // Keep the default error.
            }

            throw new Error(message);
        }

        if (!buffer.length) {
            throw new Error('Ray returned an empty image.');
        }

        // Convert PNG into a Base64 data URI.
        const imageBase64 = buffer.toString('base64');

        const imageUrl = `data:image/png;base64,${imageBase64}`;

        return {
            image_url: imageUrl,
            theme: theme,
            provider: 'Ray by Tinte',
            format: 'png'
        };

    } catch (error) {
        console.error('[Carbon] Generation failed:', {
            message: error.message,
            status: error.response?.status,
            code: error.code
        });

        throw new Error(`Carbon Error: ${error.message}`);
    }
}

module.exports = { carbon };
