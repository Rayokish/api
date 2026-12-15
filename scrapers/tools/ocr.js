
'use strict';

const axios = require('axios');
const dns = require('dns').promises;
const net = require('net');

const API_BASE = 'https://hardparse.com';
const MAX_FILE_SIZE = 25 * 1024 * 1024;
const DOWNLOAD_TIMEOUT = 60000;
const PARSE_TIMEOUT = 180000;
const MAX_DOWNLOAD_RETRIES = 3;
const MAX_REDIRECTS = 4;

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function isPrivateIP(ip) {
    if (net.isIPv4(ip)) {
        const p = ip.split('.').map(Number);

        return (
            p[0] === 0 ||
            p[0] === 10 ||
            p[0] === 127 ||
            p[0] >= 224 ||
            (p[0] === 100 && p[1] >= 64 && p[1] <= 127) ||
            (p[0] === 169 && p[1] === 254) ||
            (p[0] === 172 && p[1] >= 16 && p[1] <= 31) ||
            (p[0] === 192 && p[1] === 168) ||
            (p[0] === 192 && p[1] === 0) ||
            (p[0] === 198 && (p[1] === 18 || p[1] === 19))
        );
    }

    if (net.isIPv6(ip)) {
        const normalized = ip.toLowerCase();

        return (
            normalized === '::' ||
            normalized === '::1' ||
            normalized.startsWith('fc') ||
            normalized.startsWith('fd') ||
            normalized.startsWith('fe8') ||
            normalized.startsWith('fe9') ||
            normalized.startsWith('fea') ||
            normalized.startsWith('feb') ||
            normalized.startsWith('::ffff:127.') ||
            normalized.startsWith('::ffff:10.') ||
            normalized.startsWith('::ffff:192.168.')
        );
    }

    return true;
}

async function validatePublicUrl(value) {
    let parsed;

    try {
        parsed = new URL(value);
    } catch {
        throw new Error('Invalid image URL.');
    }

    if (parsed.protocol !== 'https:') {
        throw new Error('Only HTTPS image URLs are allowed.');
    }

    if (
        !parsed.hostname ||
        parsed.username ||
        parsed.password ||
        (parsed.port && parsed.port !== '443')
    ) {
        throw new Error('Invalid image URL.');
    }

    const hostname = parsed.hostname.replace(/^\[|\]$/g, '');

    if (
        hostname === 'localhost' ||
        hostname.endsWith('.localhost') ||
        hostname.endsWith('.local')
    ) {
        throw new Error('Private URLs are not allowed.');
    }

    if (net.isIP(hostname)) {
        if (isPrivateIP(hostname)) {
            throw new Error('Private IP addresses are not allowed.');
        }
    } else {
        let addresses;

        try {
            addresses = await dns.lookup(hostname, {
                all: true,
                verbatim: true
            });
        } catch {
            throw new Error('Image host could not be resolved.');
        }

        if (
            !addresses.length ||
            addresses.some(entry => isPrivateIP(entry.address))
        ) {
            throw new Error('Image host resolves to a private address.');
        }
    }

    return parsed;
}

function getRetryDelay(headers, attempt) {
    const retryAfter = headers?.['retry-after'];

    if (retryAfter) {
        const seconds = Number(retryAfter);

        if (Number.isFinite(seconds) && seconds > 0) {
            return Math.min(seconds * 1000, 30000);
        }

        const date = Date.parse(retryAfter);

        if (!Number.isNaN(date)) {
            return Math.min(
                Math.max(date - Date.now(), 1000),
                30000
            );
        }
    }

    return Math.min(2000 * Math.pow(2, attempt), 10000);
}

async function downloadFile(url) {
    let currentUrl = url;

    for (let redirect = 0; redirect <= MAX_REDIRECTS; redirect++) {
        const parsed = await validatePublicUrl(currentUrl);
        let redirected = false;

        for (
            let attempt = 0;
            attempt < MAX_DOWNLOAD_RETRIES;
            attempt++
        ) {
            let response;

            try {
                response = await axios.get(parsed.href, {
                    responseType: 'arraybuffer',
                    timeout: DOWNLOAD_TIMEOUT,
                    maxRedirects: 0,
                    maxContentLength: MAX_FILE_SIZE,
                    maxBodyLength: MAX_FILE_SIZE,
                    validateStatus: status =>
                        (status >= 200 && status < 300) ||
                        [301, 302, 303, 307, 308, 429].includes(status),

                    headers: {
                        'User-Agent':
                            'Mozilla/5.0 (compatible; KishAPI/2.0)',
                        'Accept':
                            'image/avif,image/webp,image/apng,image/*,application/pdf,*/*;q=0.8'
                    }
                });
            } catch (error) {
                if (error.response?.status === 429) {
                    if (attempt === MAX_DOWNLOAD_RETRIES - 1) {
                        throw new Error(
                            'Source image host rate limit reached after retries.'
                        );
                    }

                    const delay = getRetryDelay(
                        error.response.headers,
                        attempt
                    );

                    console.log(
                        `[OCR] Source returned 429. Retrying in ${delay}ms.`
                    );

                    await sleep(delay);
                    continue;
                }

                if (error.response) {
                    throw new Error(
                        `Image download failed with HTTP ${error.response.status}.`
                    );
                }

                throw new Error(
                    `Image download failed: ${error.message}`
                );
            }

            if (response.status === 429) {
                if (attempt === MAX_DOWNLOAD_RETRIES - 1) {
                    throw new Error(
                        'Source image host rate limit reached after retries.'
                    );
                }

                const delay = getRetryDelay(
                    response.headers,
                    attempt
                );

                console.log(
                    `[OCR] Source returned 429. Retrying in ${delay}ms.`
                );

                await sleep(delay);
                continue;
            }

            if ([301, 302, 303, 307, 308].includes(response.status)) {
                const location = response.headers.location;

                if (!location || redirect === MAX_REDIRECTS) {
                    throw new Error('Too many or invalid image redirects.');
                }

                currentUrl = new URL(location, parsed).href;
                redirected = true;
                break;
            }

            const buffer = Buffer.from(response.data);

            if (!buffer.length) {
                throw new Error('Downloaded file is empty.');
            }

            if (buffer.length > MAX_FILE_SIZE) {
                throw new Error('File exceeds the 25 MB upload limit.');
            }

            const contentType = String(
                response.headers['content-type'] || ''
            )
                .split(';')[0]
                .trim()
                .toLowerCase();

            const allowedTypes = {
                'image/jpeg': 'image.jpg',
                'image/png': 'image.png',
                'image/webp': 'image.webp',
                'image/tiff': 'image.tiff',
                'image/bmp': 'image.bmp',
                'application/pdf': 'document.pdf'
            };

            const filename = allowedTypes[contentType];

            if (!filename) {
                throw new Error(
                    `Unsupported file type: ${contentType || 'unknown'}`
                );
            }

            return {
                buffer,
                filename,
                contentType
            };
        }

        if (!redirected) {
            throw new Error('Unable to download image after retries.');
        }
    }

    throw new Error('Too many redirects.');
}

function validateJobUrl(path) {
    const url = new URL(path, API_BASE);

    if (
        url.protocol !== 'https:' ||
        url.hostname !== 'hardparse.com'
    ) {
        throw new Error('Invalid OCR job URL.');
    }

    return url.href;
}

async function getQueuedResult(data) {
    if (!data || !data.status_url || !data.result_url) {
        throw new Error('OCR provider returned an invalid queued job.');
    }

    const statusUrl = validateJobUrl(data.status_url);
    const resultUrl = validateJobUrl(data.result_url);

    const deadline = Date.now() + 5 * 60 * 1000;

    while (Date.now() < deadline) {
        await sleep(3000);

        const statusResponse = await axios.get(statusUrl, {
            timeout: 30000,
            headers: {
                Accept: 'application/json'
            }
        });

        const status = statusResponse.data;

        if (status.status === 'failed') {
            throw new Error(
                status.error || 'OCR processing failed.'
            );
        }

        if (status.is_terminal || status.status === 'done') {
            const resultResponse = await axios.get(resultUrl, {
                timeout: 60000,
                headers: {
                    Accept: 'application/json'
                }
            });

            return resultResponse.data;
        }
    }

    throw new Error('OCR job timed out while waiting for completion.');
}

async function ocr(url) {
    try {
        if (!url || typeof url !== 'string') {
            throw new Error('Image URL is required.');
        }

        console.log('[OCR] Starting extraction.');

        // Step 1: Download original image or PDF.
        console.log('[OCR] Downloading source file.');

        const file = await downloadFile(url);

        console.log(
            `[OCR] Downloaded ${file.filename} (${file.buffer.length} bytes).`
        );

        // Step 2: Upload to Hardparse.
        console.log('[OCR] Uploading file to Hardparse.');

        const form = new FormData();

        form.append(
            'file',
            new Blob([file.buffer], {
                type: file.contentType
            }),
            file.filename
        );

        form.append('format', 'markdown');

        const response = await axios.post(
            `${API_BASE}/v1/parse`,
            form,
            {
                timeout: PARSE_TIMEOUT,
                maxBodyLength: MAX_FILE_SIZE + 1024 * 1024,
                maxContentLength: MAX_FILE_SIZE,
                headers: {
                    Accept: 'application/json'
                },
                validateStatus: status =>
                    status === 200 || status === 202
            }
        );

        let result = response.data;

        // Step 3: Wait if the provider queued the job.
        if (response.status === 202) {
            console.log('[OCR] Job queued. Waiting for completion.');

            result = await getQueuedResult(result);
        }

        // Step 4: Validate result.
        if (
            !result ||
            typeof result.markdown !== 'string'
        ) {
            throw new Error(
                'OCR provider returned no extracted Markdown text.'
            );
        }

        console.log('[OCR] Extraction completed successfully.');

        return {
            text: result.markdown,
            pages:
                result.page_count ||
                result.pages?.length ||
                1,
            remaining:
                response.headers['x-ratelimit-remaining'] ??
                result.remaining ??
                null
        };

    } catch (error) {
        console.error('[OCR] Extraction failed:', error.message);

        if (error.response?.status === 429) {
            throw new Error(
                'OCR provider rate limit reached. Try again later.'
            );
        }

        if (error.response?.status === 503) {
            throw new Error(
                'OCR service is temporarily unavailable.'
            );
        }

        throw new Error(`OCR Error: ${error.message}`);
    }
}

module.exports = { ocr };
