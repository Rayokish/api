const axios = require('axios');
const cheerio = require('cheerio');
const qs = require('querystring');

async function tiktokDl(tiktokUrl) {
    try {
    if (!tiktokUrl) {
            throw new Error('url parameter is required');
        }

        const payload = {
            id: tiktokUrl,
            locale: 'en',
            tt: 'bmlVS1Fh'
        };

        const headers = {
            'accept': '*/*',
            'accept-encoding': 'gzip, deflate, br, zstd',
            'accept-language': 'en-US,en;q=0.9,zh-CN;q=0.8,zh;q=0.7',
            'content-type': 'application/x-www-form-urlencoded; charset=UTF-8',
            'hx-current-url': 'https://ssstik.io/',
            'hx-request': 'true',
            'hx-target': 'target',
            'hx-trigger': '_gcaptcha_pt',
            'origin': 'https://ssstik.io',
            'priority': 'u=1, i',
            'referer': 'https://ssstik.io/',
            'sec-ch-ua': '"Google Chrome";v="137", "Chromium";v="137", "Not/A)Brand";v="24"',
            'sec-ch-ua-mobile': '?0',
            'sec-ch-ua-platform': '"Windows"',
            'sec-fetch-dest': 'empty',
            'sec-fetch-mode': 'cors',
            'sec-fetch-site': 'same-origin',
            'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36'
        };

        const response = await axios.post('https://ssstik.io/abc?url=dl', qs.stringify(payload), {
            headers: headers
        });

        const $ = cheerio.load(response.data);

        const username = $('h2').text().trim();
        const title = $('p.maintext').text().trim();
        const thumbnailUrl = $('img.result_author').attr('src');
        const videoUrl = $('a.download_link.without_watermark').attr('href');
        const audioUrl = $('a.download_link.music').attr('href');

            return {
                username,
                title,
                thumbnailUrl,
                videoUrl,
                audioUrl
            };
    } catch (error) {
        console.error('Error:', error);
        return { 
            success: false,
            error: 'Failed to scrape TikTok data',
            details: error.message
        };
    }
}

module.exports = { tiktokDl };
