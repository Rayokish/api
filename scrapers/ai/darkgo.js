
'use strict';

const axios = require('axios');
const cheerio = require('cheerio');

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

const BASE_URL = 'https://html.duckduckgo.com/html/';

const HEADERS = {
    'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    'Accept':
        'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
    'Accept-Language': 'en-US,en;q=0.9',
    'Cache-Control': 'no-cache'
};

function cleanText(value) {
    return String(value || '')
        .replace(/\s+/g, ' ')
        .trim();
}

function resolveUrl(url) {
    if (!url) return null;

    try {
        const parsed = new URL(url, BASE_URL);

        // Resolve DuckDuckGo redirect links.
        const redirect = parsed.searchParams.get('uddg');

        if (redirect) {
            return decodeURIComponent(redirect);
        }

        if (parsed.protocol === 'https:' ||
            parsed.protocol === 'http:') {
            return parsed.href;
        }

        return null;
    } catch {
        return null;
    }
}

function extractResults(html) {
    const $ = cheerio.load(html);
    const results = [];

    $('.result').each((_, element) => {
        const item = $(element);

        const titleElement = item.find('.result__title a').first();

        const title = cleanText(titleElement.text());
        const source = resolveUrl(titleElement.attr('href'));

        const description = cleanText(
            item.find('.result__snippet').first().text()
        );

        if (!title || !source) return;

        results.push({
            title,
            description,
            source
        });
    });

    return results;
}

async function darkgo(query, limit = 10) {
    if (typeof query !== 'string' || !query.trim()) {
        throw new Error('DarkGo Error: A valid search query is required.');
    }

    const searchQuery = query.trim();

    const resultLimit = Math.min(
        20,
        Math.max(1, Number(limit) || 10)
    );

    let lastError;

    for (let attempt = 1; attempt <= 3; attempt++) {
        try {
            const response = await axios.get(BASE_URL, {
                params: {
                    q: searchQuery,
                    kl: 'us-en',
                    kp: '-2'
                },
                headers: HEADERS,
                timeout: 20000,
                maxRedirects: 5,
                responseType: 'text',
                validateStatus: status => status >= 200 && status < 400
            });

            const html = response.data;

            if (typeof html !== 'string' || !html.length) {
                throw new Error('Empty response from DuckDuckGo.');
            }

            if (
                /anomaly-modal|bots use duckduckgo|captcha/i.test(html)
            ) {
                throw new Error(
                    'DuckDuckGo returned an anti-bot verification page.'
                );
            }

            const results = extractResults(html);

            if (!results.length) {
                throw new Error(
                    'No search results were extracted from DuckDuckGo.'
                );
            }

            return {
                success: true,
                query: searchQuery,
                total: results.length,
                results: results.slice(0, resultLimit)
            };

        } catch (error) {
            lastError = error;

            const status = error.response?.status;

            const retryable =
                !status ||
                status === 429 ||
                status === 403 ||
                status >= 500 ||
                [
                    'ECONNABORTED',
                    'ETIMEDOUT',
                    'ECONNRESET',
                    'EAI_AGAIN',
                    'ENOTFOUND'
                ].includes(error.code);

            if (!retryable || attempt === 3) {
                break;
            }

            await sleep(attempt * 1500);
        }
    }

    const status = lastError?.response?.status;

    if (status === 403) {
        throw new Error(
            'DarkGo Error: DuckDuckGo blocked the server request (403).'
        );
    }

    if (status === 429) {
        throw new Error(
            'DarkGo Error: DuckDuckGo rate limited the server (429).'
        );
    }

    if (
        lastError?.code === 'ECONNABORTED' ||
        lastError?.code === 'ETIMEDOUT'
    ) {
        throw new Error(
            'DarkGo Error: Request timed out after 3 attempts.'
        );
    }

    throw new Error(
        `DarkGo Error: ${lastError?.message || 'Unknown search error'}`
    );
}

module.exports = { darkgo };
