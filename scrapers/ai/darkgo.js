
'use strict';

const axios = require('axios');
const cheerio = require('cheerio');

const TIMEOUT = 15000;

const HEADERS = {
    'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Accept-Language': 'en-US,en;q=0.9',
    'Connection': 'keep-alive'
};

const ENDPOINTS = [
    {
        name: 'DuckDuckGo Lite',
        url: 'https://lite.duckduckgo.com/lite/',
        selector: '.result-link',
        description: '.result-snippet'
    },
    {
        name: 'DuckDuckGo HTML',
        url: 'https://html.duckduckgo.com/html/',
        selector: '.result__title a',
        description: '.result__snippet'
    }
];

function clean(value) {
    return String(value || '').replace(/\s+/g, ' ').trim();
}

function resolveUrl(href) {
    if (!href) return null;

    try {
        const url = new URL(href, 'https://duckduckgo.com');

        const redirected = url.searchParams.get('uddg');

        const finalUrl = redirected || url.href;
        const parsed = new URL(finalUrl);

        if (!['http:', 'https:'].includes(parsed.protocol)) {
            return null;
        }

        return parsed.href;
    } catch {
        return null;
    }
}

function parseResults(html, endpoint) {
    const $ = cheerio.load(html);
    const results = [];

    $(endpoint.selector).each((_, element) => {
        const link = $(element);

        const title = clean(link.text());
        const source = resolveUrl(link.attr('href'));

        const container = link.closest('.result');

        const description = clean(
            container.find(endpoint.description).first().text()
        );

        if (!title || !source) return;

        if (results.some(item => item.source === source)) return;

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

    const errors = [];

    for (const endpoint of ENDPOINTS) {
        try {
            const response = await axios.get(endpoint.url, {
                params: {
                    q: searchQuery
                },
                headers: HEADERS,
                timeout: TIMEOUT,
                maxRedirects: 3,
                responseType: 'text',
                validateStatus: status => status === 200
            });

            if (typeof response.data !== 'string') {
                throw new Error('Invalid HTML response.');
            }

            if (/anomaly-modal|captcha|bot verification/i.test(response.data)) {
                throw new Error('Provider returned an anti-bot page.');
            }

            const results = parseResults(response.data, endpoint);

            if (!results.length) {
                throw new Error('No search results found.');
            }

            const selected = results.slice(0, resultLimit);

            return {
                success: true,
                query: searchQuery,
                provider: endpoint.name,
                total: selected.length,
                response: selected[0].description || selected[0].title,
                source: selected[0].source,
                results: selected
            };

        } catch (error) {
            const status = error.response?.status;

            errors.push({
                provider: endpoint.name,
                status: status || null,
                code: error.code || null,
                message: error.message
            });
        }
    }

    const timeout = errors.every(error =>
        error.code === 'ECONNABORTED' ||
        error.code === 'ETIMEDOUT'
    );

    const blocked = errors.some(error =>
        error.status === 403 ||
        error.status === 429 ||
        /anti-bot/i.test(error.message)
    );

    if (timeout) {
        throw new Error(
            'DarkGo Error: Both DuckDuckGo endpoints timed out. Check Render outbound connectivity.'
        );
    }

    if (blocked) {
        throw new Error(
            'DarkGo Error: DuckDuckGo blocked the requests. Try another search provider.'
        );
    }

    throw new Error(
        'DarkGo Error: All search providers failed: ' +
        errors.map(e => `${e.provider}: ${e.message}`).join(' | ')
    );
}

module.exports = { darkgo };
