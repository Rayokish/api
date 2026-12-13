
const axios = require('axios');
const { GoogleGenerativeAI } = require('@google/generative-ai');

const GEMINI_API_KEY = process.env.GEMINI_API_KEY;

if (!GEMINI_API_KEY) {
    console.error('[Vision] GEMINI_API_KEY is missing!');
}

const genAI = GEMINI_API_KEY
    ? new GoogleGenerativeAI(GEMINI_API_KEY)
    : null;

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function getErrorDetails(error) {
    const status = error.status ||
        error.response?.status ||
        error.httpStatusCode;

    const message = error.message || 'Unknown error';

    return { status, message };
}

async function vision(
    imageUrl,
    prompt = 'Describe this image in detail'
) {
    if (!GEMINI_API_KEY || !genAI) {
        throw new Error('Vision Error: Gemini API key is not configured.');
    }

    if (!imageUrl) {
        throw new Error('Vision Error: Image URL is required.');
    }

    if (typeof imageUrl !== 'string' ||
        !/^https?:\/\//i.test(imageUrl)) {
        throw new Error('Vision Error: Invalid image URL.');
    }

    try {
        // Download image
        const imageResponse = await axios.get(imageUrl, {
            responseType: 'arraybuffer',
            timeout: 20000,
            maxContentLength: 10 * 1024 * 1024,
            maxBodyLength: 10 * 1024 * 1024
        });

        const mimeType = (
            imageResponse.headers['content-type'] || ''
        ).split(';')[0].trim().toLowerCase();

        const allowedTypes = [
            'image/jpeg',
            'image/png',
            'image/webp',
            'image/gif'
        ];

        if (!allowedTypes.includes(mimeType)) {
            throw new Error(
                `Unsupported image type: ${mimeType || 'unknown'}`
            );
        }

        const base64Image = Buffer.from(
            imageResponse.data
        ).toString('base64');

        // Gemini model
        const model = genAI.getGenerativeModel({
            model: 'gemini-3.1-flash-lite'
        });

        let lastError;

        // Initial request + maximum 2 retries
        for (let attempt = 0; attempt < 3; attempt++) {
            try {
                const result = await model.generateContent({
                    contents: [{
                        role: 'user',
                        parts: [
                            { text: prompt },
                            {
                                inlineData: {
                                    data: base64Image,
                                    mimeType
                                }
                            }
                        ]
                    }]
                });

                const response = result.response.text();

                if (!response) {
                    throw new Error('Gemini returned an empty response.');
                }

                return { response };

            } catch (error) {
                lastError = error;

                const { status, message } = getErrorDetails(error);

                console.error(
                    `[Vision] Gemini attempt ${attempt + 1}/3 failed:`,
                    { status, message }
                );

                const retryable =
                    status === 429 ||
                    status === 500 ||
                    status === 502 ||
                    status === 503 ||
                    status === 504 ||
                    /timeout|ECONNRESET|ETIMEDOUT/i.test(message);

                if (!retryable || attempt === 2) {
                    break;
                }

                const retryAfter = Number(
                    error.response?.headers?.['retry-after']
                );

                const delay = retryAfter > 0
                    ? Math.min(retryAfter * 1000, 30000)
                    : Math.min(1000 * (2 ** attempt), 10000);

                await sleep(delay + Math.floor(Math.random() * 500));
            }
        }

        const { status, message } = getErrorDetails(lastError);

        if (status === 429) {
            throw new Error(
                'Gemini rate limit/quota exceeded (429). Check your Google AI usage and limits.'
            );
        }

        if (status === 403) {
            throw new Error(
                'Gemini access denied (403). Check API key permissions and API access.'
            );
        }

        if (status === 400) {
            throw new Error(
                `Gemini rejected the request (400): ${message}`
            );
        }

        throw new Error(
            `Gemini request failed${status ? ` (${status})` : ''}: ${message}`
        );

    } catch (error) {
        console.error('[Vision] Error:', error.message);

        throw new Error(`Vision Error: ${error.message}`);
    }
}

module.exports = { vision };
