
'use strict';

const axios = require('axios');

const API_URL = 'https://api.ocr.space/parse/image';
const API_TIMEOUT = 45000;

function validateImageUrl(value) {
    let parsed;

    try {
        parsed = new URL(value);
    } catch {
        throw new Error('Invalid image URL.');
    }

    if (
        parsed.protocol !== 'https:' ||
        !parsed.hostname ||
        parsed.username ||
        parsed.password
    ) {
        throw new Error('A valid public HTTPS image URL is required.');
    }

    const hostname = parsed.hostname.toLowerCase();

    if (
        hostname === 'localhost' ||
        hostname.endsWith('.localhost') ||
        hostname.endsWith('.local') ||
        hostname === '127.0.0.1' ||
        hostname === '0.0.0.0' ||
        hostname === '::1' ||
        /^10\./.test(hostname) ||
        /^192\.168\./.test(hostname) ||
        /^169\.254\./.test(hostname) ||
        /^172\.(1[6-9]|2[0-9]|3[01])\./.test(hostname)
    ) {
        throw new Error('Private image URLs are not allowed.');
    }

    return parsed.href;
}

async function ocr(url) {
    try {
        if (!url || typeof url !== 'string') {
            throw new Error('Image URL is required.');
        }

        const apiKey = process.env.OCR_SPACE_API_KEY;

        if (!apiKey) {
            throw new Error('OCR_SPACE_API_KEY is not configured.');
        }

        const imageUrl = validateImageUrl(url);

        console.log('[OCR] Starting OCR.space extraction.');

        const form = new URLSearchParams();

        form.append('url', imageUrl);
        form.append('language', 'auto');
        form.append('OCREngine', '2');
        form.append('isOverlayRequired', 'false');
        form.append('scale', 'true');

        const response = await axios.post(API_URL, form.toString(), {
            headers: {
                apikey: apiKey,
                'Content-Type': 'application/x-www-form-urlencoded',
                Accept: 'application/json'
            },
            timeout: API_TIMEOUT,
            maxContentLength: 5 * 1024 * 1024,
            validateStatus: () => true
        });

        if (response.status < 200 || response.status >= 300) {
            throw new Error(
                `OCR.space returned HTTP ${response.status}.`
            );
        }

        const data = response.data;

        if (!data || typeof data !== 'object') {
            throw new Error('OCR.space returned an invalid response.');
        }

        if (data.IsErroredOnProcessing) {
            const details = Array.isArray(data.ErrorMessage)
                ? data.ErrorMessage.join('; ')
                : data.ErrorMessage || data.ErrorDetails;

            throw new Error(
                details || 'OCR.space could not process this image.'
            );
        }

        const results = Array.isArray(data.ParsedResults)
            ? data.ParsedResults
            : [];

        const successfulResults = results.filter(
            item =>
                item &&
                String(item.FileParseExitCode) === '1' &&
                typeof item.ParsedText === 'string'
        );

        if (!successfulResults.length) {
            const providerError = results
                .map(item => item?.ErrorMessage || item?.ErrorDetails)
                .filter(Boolean)
                .join('; ');

            throw new Error(
                providerError ||
                data.ErrorMessage ||
                'No text could be extracted from the supplied file.'
            );
        }

        const extractedText = successfulResults
            .map(item => item.ParsedText.trim())
            .filter(Boolean)
            .join('\n\n');

        if (!extractedText) {
            throw new Error('No readable text was found in the image.');
        }

        console.log('[OCR] Extraction completed successfully.');

        return {
            text: extractedText,
            pages: successfulResults.length,
            remaining: null
        };

    } catch (error) {
        console.error('[OCR] Extraction failed:', {
            message: error.message,
            status: error.response?.status,
            code: error.code
        });

        throw new Error(`OCR Error: ${error.message}`);
    }
}

module.exports = { ocr };
