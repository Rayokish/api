
'use strict';

const axios = require('axios');
const dns = require('dns').promises;
const net = require('net');

const API_URL = 'https://api.ocr.space/parse/image';

const MAX_FILE_SIZE = 1024 * 1024;
const DOWNLOAD_TIMEOUT = 15000;
const OCR_TIMEOUT = 45000;
const MAX_REDIRECTS = 3;

function isPrivateIP(ip) {
    if (net.isIPv4(ip)) {
        const p = ip.split('.').map(Number);

        return (
            p[0] === 0 ||
            p[0] === 10 ||
            p[0] === 127 ||
            p[0] >= 224 ||
            (p[0] === 169 && p[1] === 254) ||
            (p[0] === 172 && p[1] >= 16 && p[1] <= 31) ||
            (p[0] === 192 && p[1] === 168) ||
            (p[0] === 100 && p[1] >= 64 && p[1] <= 127)
        );
    }

    if (net.isIPv6(ip)) {
        const value = ip.toLowerCase();

        return (
            value === '::' ||
            value === '::1' ||
            value.startsWith('fc') ||
            value.startsWith('fd') ||
            value.startsWith('fe8') ||
            value.startsWith('fe9') ||
            value.startsWith('fea') ||
            value.startsWith('feb') ||
            value.startsWith('::ffff:127.') ||
            value.startsWith('::ffff:10.') ||
            value.startsWith('::ffff:192.168.')
        );
    }

    return true;
}

async function validateUrl(value) {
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
        parsed.password ||
        (parsed.port && parsed.port !== '443')
    ) {
        throw new Error('Only public HTTPS image URLs are allowed.');
    }

    const hostname = parsed.hostname.replace(/^\[|\]$/g, '');

    if (
        hostname === 'localhost' ||
        hostname.endsWith('.localhost') ||
        hostname.endsWith('.local')
    ) {
        throw new Error('Private image URLs are not allowed.');
    }

    if (net.isIP(hostname)) {
        if (isPrivateIP(hostname)) {
            throw new Error('Private IP addresses are not allowed.');
        }
    } else {
        const addresses = await dns.lookup(hostname, {
            all: true,
            verbatim: true
        });

        if (
            !addresses.length ||
            addresses.some(item => isPrivateIP(item.address))
        ) {
            throw new Error('Image host resolves to a private address.');
        }
    }

    return parsed;
}

async function downloadImage(url) {
    let currentUrl = url;

    for (let redirect = 0; redirect <= MAX_REDIRECTS; redirect++) {
        const parsed = await validateUrl(currentUrl);

        const response = await axios.get(parsed.href, {
            responseType: 'arraybuffer',
            timeout: DOWNLOAD_TIMEOUT,
            maxRedirects: 0,
            maxContentLength: MAX_FILE_SIZE,
            maxBodyLength: MAX_FILE_SIZE,
            validateStatus: () => true,
            headers: {
                'User-Agent': 'Mozilla/5.0 (compatible; KishAPI/2.0)',
                Accept: 'image/jpeg,image/png,image/webp,image/tiff,image/bmp,application/pdf'
            }
        });

        if ([301, 302, 303, 307, 308].includes(response.status)) {
            const location = response.headers.location;

            if (!location || redirect === MAX_REDIRECTS) {
                throw new Error('Too many image redirects.');
            }

            currentUrl = new URL(location, parsed).href;
            continue;
        }

        if (response.status === 429) {
            throw new Error(
                'The image host is rate-limiting downloads. Try another image URL.'
            );
        }

        if (response.status < 200 || response.status >= 300) {
            throw new Error(
                `Image download failed with HTTP ${response.status}.`
            );
        }

        const buffer = Buffer.from(response.data);

        if (!buffer.length) {
            throw new Error('Downloaded image is empty.');
        }

        if (buffer.length > MAX_FILE_SIZE) {
            throw new Error('Free OCR limit: image must not exceed 1 MB.');
        }

        const type = String(
            response.headers['content-type'] || ''
        ).split(';')[0].trim().toLowerCase();

        const extensions = {
            'image/jpeg': 'jpg',
            'image/png': 'png',
            'image/webp': 'webp',
            'image/tiff': 'tiff',
            'image/bmp': 'bmp',
            'application/pdf': 'pdf'
        };

        const extension = extensions[type];

        if (!extension) {
            throw new Error(
                `Unsupported file type: ${type || 'unknown'}.`
            );
        }

        return {
            buffer,
            type,
            filename: `kish-ocr.${extension}`
        };
    }

    throw new Error('Image redirect limit exceeded.');
}

async function ocr(url) {
    try {
        if (!url || typeof url !== 'string') {
            throw new Error('Image URL is required.');
        }

        const apiKey = process.env.OCR_SPACE_API_KEY;

        if (!apiKey) {
            throw new Error('OCR_SPACE_API_KEY is missing.');
        }

        console.log('[OCR] Downloading image from source.');

        const file = await downloadImage(url);

        console.log(
            `[OCR] Downloaded ${file.filename}: ${file.buffer.length} bytes.`
        );

        // Upload actual file instead of asking OCR.space to fetch a URL.
        const form = new FormData();

        form.append(
            'file',
            new Blob([file.buffer], { type: file.type }),
            file.filename
        );

        form.append('language', 'auto');
        form.append('OCREngine', '2');
        form.append('isOverlayRequired', 'false');
        form.append('scale', 'true');

        console.log('[OCR] Uploading image to OCR.space.');

        const response = await axios.post(
            API_URL,
            form,
            {
                headers: {
                    apikey: apiKey,
                    Accept: 'application/json'
                },
                timeout: OCR_TIMEOUT,
                maxBodyLength: MAX_FILE_SIZE + 1024 * 100,
                maxContentLength: 5 * 1024 * 1024,
                validateStatus: () => true
            }
        );

        if (response.status === 429) {
            throw new Error(
                'OCR.space free API rate limit reached. Try again later.'
            );
        }

        if (response.status < 200 || response.status >= 300) {
            throw new Error(
                `OCR.space returned HTTP ${response.status}.`
            );
        }

        const data = response.data;

        if (!data || typeof data !== 'object') {
            throw new Error('Invalid OCR.space response.');
        }

        if (data.IsErroredOnProcessing) {
            const details = Array.isArray(data.ErrorMessage)
                ? data.ErrorMessage.join('; ')
                : data.ErrorMessage || data.ErrorDetails;

            throw new Error(
                details || 'OCR processing failed.'
            );
        }

        const results = Array.isArray(data.ParsedResults)
            ? data.ParsedResults
            : [];

        const successful = results.filter(
            item =>
                item &&
                String(item.FileParseExitCode) === '1' &&
                typeof item.ParsedText === 'string'
        );

        const text = successful
            .map(item => item.ParsedText.trim())
            .filter(Boolean)
            .join('\n\n');

        if (!text) {
            throw new Error(
                'No readable text found in the supplied file.'
            );
        }

        console.log('[OCR] Extraction completed successfully.');

        return {
            text,
            pages: successful.length,
            remaining: null
        };

    } catch (error) {
        console.error('[OCR] Error:', error.message);

        throw new Error(`OCR Error: ${error.message}`);
    }
}

module.exports = { ocr };
