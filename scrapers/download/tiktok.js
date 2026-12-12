
const axios = require('axios');
const cheerio = require('cheerio');

const BASE_URL = 'https://ssstik.io';

const USER_AGENT =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function extractToken(html) {
    const patterns = [
        /\btt\s*:\s*["']([^"']+)["']/,
        /\btt\s*=\s*["']([^"']+)["']/,
        /name=["']tt["']\s+value=["']([^"']+)["']/,
        /["']tt["']\s*:\s*["']([^"']+)["']/
    ];

    for (const pattern of patterns) {
        const match = html.match(pattern);
        if (match) return match[1];
    }

    return null;
}

function extractCookies(headers) {
    return (headers['set-cookie'] || [])
        .map(cookie => cookie.split(';')[0])
        .join('; ');
}

async function tiktokDl(url) {
    if (!url) throw new Error('URL parameter is required');

    if (!/^https?:\/\/(?:www\.|vm\.|vt\.)?tiktok\.com\//i.test(url)) {
        throw new Error('Invalid TikTok URL');
    }

    try {
        const client = axios.create({
            timeout: 30000,
            maxRedirects: 5,
            validateStatus: status => status >= 200 && status < 400,
            headers: {
                'User-Agent': USER_AGENT,
                'Accept-Language': 'en-US,en;q=0.9',
                'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
            }
        });

        // Maintain cookies throughout the session.
        const cookieJar = {};

        function saveCookies(headers) {
            for (const cookie of headers['set-cookie'] || []) {
                const pair = cookie.split(';')[0];
                const index = pair.indexOf('=');

                if (index > 0) {
                    cookieJar[pair.slice(0, index)] = pair.slice(index + 1);
                }
            }
        }

        function getCookies() {
            return Object.entries(cookieJar)
                .map(([key, value]) => `${key}=${value}`)
                .join('; ');
        }

        // 1. Initialize SSSTik session.
        const homepage = await client.get(`${BASE_URL}/en`);

        saveCookies(homepage.headers);

        const html = String(homepage.data || '');

        if (/captcha|verify you are human|access denied/i.test(html)) {
            throw new Error('SSSTik security challenge detected');
        }

        // 2. Extract security token.
        const token = extractToken(html);

        if (!token) {
            throw new Error(
                'SSSTik security token unavailable; homepage structure may have changed'
            );
        }

        // 3. Submit TikTok URL.
        const response = await client.post(
            `${BASE_URL}/abc?url=dl`,
            new URLSearchParams({
                id: url,
                locale: 'en',
                tt: token
            }).toString(),
            {
                headers: {
                    'User-Agent': USER_AGENT,
                    'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
                    'Accept': '*/*',
                    'Origin': BASE_URL,
                    'Referer': `${BASE_URL}/en`,
                    'Cookie': getCookies(),
                    'hx-current-url': `${BASE_URL}/en`,
                    'hx-request': 'true',
                    'hx-target': 'target',
                    'hx-trigger': '_gcaptcha_pt'
                }
            }
        );

        saveCookies(response.headers);

        // 4. Parse response.
        const $ = cheerio.load(response.data);

        const video_urls = [];

        $('a[href]').each((i, element) => {
            const href = $(element).attr('href');
            if (!href) return;

            try {
                const media = new URL(href, BASE_URL);

                const allowedHosts = [
                    'ssstik.io',
                    'ssscdn.io',
                    'tikcdn.io'
                ];

                const allowed = allowedHosts.some(host =>
                    media.hostname === host ||
                    media.hostname.endsWith(`.${host}`)
                );

                if (
                    allowed &&
                    (
                        /\.mp4(?:$|\?)/i.test(media.href) ||
                        /download|video/i.test(
                            $(element).text() + ' ' + media.href
                        )
                    )
                ) {
                    if (!video_urls.includes(media.href)) {
                        video_urls.push(media.href);
                    }
                }
            } catch {
                // Ignore invalid links.
            }
        });

        const title =
            $('h1').first().text().trim() ||
            $('.maintext').first().text().trim() ||
            'TikTok Video';

        const thumbnail =
            $('img[src]').first().attr('src') || null;

        if (!video_urls.length) {
            throw new Error('SSSTik returned no downloadable media');
        }

        return {
            success: true,
            title,
            author: 'Unknown',
            video_url: video_urls[0],
            download_url: video_urls[0],
            thumbnail,
            video_urls
        };

    } catch (error) {
        console.error('[TikTok] Scraper failed:', {
            status: error.response?.status || null,
            message: error.message
        });

        throw new Error(
            error.response?.status
                ? `SSSTik HTTP ${error.response.status}`
                : error.message
        );
    }
}

module.exports = { tiktokDl };
