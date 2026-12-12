const axios = require('axios');

async function ytDl(url, format) {
    try {
        const isYouTubeUrl = /^(?:(?:https?:)?\/\/)?(?:(?:(?:www|m(?:usic)?)\.)?youtu(?:\.be|be\.com)\/(?:shorts\/|live\/|v\/e(?:mbed)?\/|watch(?:\/|\?(?:\S+=\S+&)*v=)|oembed\?url=https?%3A\/\/(?:www|m(?:usic)?)\.youtube\.com\/watch\?(?:\S+=\S+&)*v%3D|attribution_link\?(?:\S+=\S+&)*u=(?:\/|%2F)watch(?:\?|%3F)v(?:=|%3D))?|www\.youtube-nocookie\.com\/embed\/)(([\w-]{11}))[\?&#]?\S*$/;
        
        if (!isYouTubeUrl.test(url)) {
            return {
                status: false,
                message: "Invalid YouTube URL"
            };
        }

        if (format !== 'mp3' && format !== 'mp4') {
            return {
                status: false,
                message: "Invalid format. Only 'mp3' or 'mp4' are supported"
            };
        }

        const ytsResponse = await axios.get(`https://api.allorigins.win/raw?url=https://yts.giftedtech.web.id/?q=${url}`);
        const videoData = ytsResponse.data.videos[0];
        
        if (!videoData) {
            return {
                status: false,
                message: "No video data found"
            };
        }

        const { thumbnail: thumbnailUrl, duration, name: title, id } = videoData;
        const headers = {
            'Accept': 'application/json, text/plain, */*',
            'Content-Type': 'application/json',
            'Access-Control-Allow-Origin': '*',
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/115.0.0.0 Safari/537.36',
            'Referer': 'https://id.ytmp3.mobi/',
        };

        const initResponse = await axios.get(
            `https://d.ymcdn.org/api/v1/init?p=y&23=1llum1n471&_=${Math.random()}`,
            { headers }
        );

        if (!initResponse.data?.convertURL) {
            return {
                message: "Conversion service unavailable"
            };
        }

        const convertResponse = await axios.get(
            `${initResponse.data.convertURL}&v=${id}&f=${format}&_=${Math.random()}`,
            { headers }
        );
        const { progressURL, downloadURL } = convertResponse.data;

        await monitorConversionProgress(progressURL, headers);

        return {
                format,
                duration,
                title,
                thumbnail: thumbnailUrl,
                download_url: downloadURL
        };

    } catch (error) {
        return {
            message: error.message || "An error occurred during processing"
        };
    }
}

async function monitorConversionProgress(progressURL, headers) {
    let attempts = 0;
    const maxAttempts = 90; 
    
    while (attempts < maxAttempts) {
        attempts++;
        
        try {
            const response = await axios.get(progressURL, { headers });
            const { error, progress } = response.data;

            if (error > 0) {
                throw new Error(`Conversion error: ${error}`);
            }

            if (progress >= 3) {
                return true;
            }

            await new Promise(resolve => setTimeout(resolve, 200));
        } catch (error) {
            throw new Error(`Progress check failed: ${error.message}`);
        }
    }

    throw new Error("Conversion timeout - server taking too long to process");
}


module.exports = {
  ytDl
};
