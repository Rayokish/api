const axios = require('axios');

async function ytDl(url, format) {
    try {
        const isYouTubeUrl = /^(?:(?:https?:)?\/\/)?(?:(?:(?:www|m(?:usic)?)\.)?youtu(?:\.be|be\.com)\/(?:shorts\/|live\/|v\/e(?:mbed)?\/|watch(?:\/|\?(?:\S+=\S+&)*v=)|oembed\?url=https?%3A\/\/(?:www|m(?:usic)?)\.youtube\.com\/watch\?(?:\S+=\S+&)*v%3D|attribution_link\?(?:\S+=\S+&)*u=(?:\/|%2F)watch(?:\?|%3F)v(?:=|%3D))?|www\.youtube-nocookie\.com\/embed\/)(([\w-]{11}))[\?&#]?\S*$/;
        
        if (!isYouTubeUrl.test(url)) {
            throw new Error("Invalid YouTube URL");
        }

        if (format !== 'mp3' && format !== 'mp4') {
            throw new Error("Invalid format. Only 'mp3' or 'mp4' are supported");
        }

        // ✅ Using Vevioz API instead of the dead Gifted API
        const apiUrl = format === 'mp3' 
            ? `https://api.vevioz.com/api/button/mp3/${url}` 
            : `https://api.vevioz.com/api/button/mp4/${url}`;

        const response = await axios.get(apiUrl, {
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
            },
            timeout: 15000
        });

        const html = response.data;
        const downloadUrlMatch = html.match(/href="([^"]+)"/);
        
        if (!downloadUrlMatch || !downloadUrlMatch[1]) {
            throw new Error("Failed to extract download link from YouTube provider.");
        }

        return {
            format: format,
            title: "YouTube Media",
            download_url: downloadUrlMatch[1]
        };

    } catch (error) {
        // ✅ Throw the error so routes/downloader.js catches it and sends Status 500 (Offline)
        throw new Error(error.message || "Failed to process YouTube link");
    }
}

module.exports = {
  ytDl
};
