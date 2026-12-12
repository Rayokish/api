
const axios = require('axios');
const cheerio = require('cheerio');

const BASE_URL = 'https://ssstik.io';

const USER_AGENT =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

async function tiktokDl(url) {
    try {
        if (!url) {
            throw new Error('URL parameter is required');
        }

        if (!/tiktok\.com/i.test(url)) {
            throw new Error('Invalid TikTok URL');
        }

        const client = axios.create({
            timeout: 25000,
            maxRedirects: 5,
            headers: {
                'User-Agent': USER_AGENT,
                'Accept-Language': 'en-US,en;q=0.9'
            }
        });

        // Step 1: Open SSSTik homepage
        const homepage = await client.get(`${BASE_URL}/en`);

        // Preserve session cookies
        const cookies = (homepage.headers['set-cookie'] || [])
            .map(cookie => cookie.split(';')[0])
            .join('; ');

        // Step 2: Extract dynamic token
        const tokenMatch = homepage.data.match(
            /tt\s*:\s*['"]([a-zA-Z0-9_-]+)['"]/
        ) || homepage.data.match(
            /\btt\s*=\s*['"]([a-zA-Z0-9_-]+)['"]/
        );

        if (!tokenMatch) {
            throw new Error('SSSTik security token not found');
        }

        const token = tokenMatch[1];

        // Step 3: Submit TikTok URL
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
                    'Content-Type':
                        'application/x-www-form-urlencoded; charset=UTF-8',
                    'Accept': '*/*',
                    'Origin': BASE_URL,
                    'Referer': `${BASE_URL}/en`,
                    'Cookie': cookies,
                    'hx-current-url': `${BASE_URL}/en`,
                    'hx-request': 'true',
                    'hx-target': 'target',
                    'hx-trigger': '_gcaptcha_pt'
                }
            }
        );

        // Step 4: Parse returned HTML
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

                const allowed = allowedHosts.some(
                    host =>
                        media.hostname === host ||
                        media.hostname.endsWith(`.${host}`)
                );

                if (
                    allowed &&
                    (
                        /\.mp4(?:$|\?)/i.test(media.href) ||
                        /download|video|ssstik/i.test(
                            $(element).text() + ' ' + media.href
                        )
                    )
                ) {
                    if (!video_urls.includes(media.href)) {
                        video_urls.push(media.href);
                    }
                }
            } catch {
                // Ignore malformed links
            }
        });

        // Step 5: Extract metadata
        const title =
            $('h1').first().text().trim() ||
            $('.maintext').first().text().trim() ||
            'TikTok Video';

        const thumbnail =
            $('img[src]').first().attr('src') ||
            null;

        if (!video_urls.length) {
            console.error(
                '[TikTok] SSSTik returned no download links:',
                response.status
            );

            throw new Error(
                'SSSTik returned no downloadable media'
            );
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
        console.error('[TikTok] SSSTik Error:', {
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
