const axios = require('axios');
const qs = require('querystring');

async function twtDl(twitterUrl) {
    try {
    if (!twitterUrl) {
            throw new Error('url parameter is required');
        }

        const postData = qs.stringify({
            query: twitterUrl,
            vt: 'twitter'
        });

        const headers = {
            'authority': 'ssvid.net',
            'accept': '*/*',
            'accept-encoding': 'gzip, deflate, br, zstd',
            'accept-language': 'en-US,en;q=0.9,zh-CN;q=0.8,zh;q=0.7',
            'content-length': postData.length.toString(),
            'content-type': 'application/x-www-form-urlencoded; charset=UTF-8',
            'origin': 'https://ssvid.net',
            'priority': 'u=1, i',
            'referer': 'https://ssvid.net/twitter-video-downloader',
            'sec-ch-ua': '"Chromium";v="136", "Google Chrome";v="136", "Not.A/Brand";v="99"',
            'sec-ch-ua-mobile': '?0',
            'sec-ch-ua-platform': '"Windows"',
            'sec-fetch-dest': 'empty',
            'sec-fetch-mode': 'cors',
            'sec-fetch-site': 'same-origin',
            'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36',
            'x-requested-with': 'XMLHttpRequest'
        };

        const response = await axios.post('https://ssvid.net/api/ajax/search', postData, {
            headers: headers
        });

        return {
            title: response.data.data?.title,
            thumbnail: response.data.data?.thumbnail,
            audioUrls: response.data.data?.links?.audio?.map(a => a.url) || [],
            videoUrls: response.data.data?.links?.video?.map(v => v.url) || [],
        };

    } catch (error) {
        console.error('Error:', error);
        return { 
            error: 'Failed to fetch Twitter video info',
            details: error.message 
        };
    }
};

module.exports = { twtDl };
