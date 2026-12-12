const axios = require('axios');

// ============================================================
// YOUTUBE DOWNLOADER (Fixed to use Vevioz API)
// ============================================================
async function ytDl(url, format) {
    try {
        const isYouTubeUrl = /^(?:(?:https?:)?\/\/)?(?:(?:(?:www|m(?:usic)?)\.)?youtu(?:\.be|be\.com)\/(?:shorts\/|live\/|v\/e(?:mbed)?\/|watch(?:\/|\?(?:\S+=\S+&)*v=)|oembed\?url=https?%3A\/\/(?:www|m(?:usic)?)\.youtube\.com\/watch\?(?:\S+=\S+&)*v%3D|attribution_link\?(?:\S+=\S+&)*u=(?:\/|%2F)watch(?:\?|%3F)v(?:=|%3D))?|www\.youtube-nocookie\.com\/embed\/)(([\w-]{11}))[\?&#]?\S*$/;
        
        if (!isYouTubeUrl.test(url)) {
            throw new Error("Invalid YouTube URL");
        }

        if (format !== 'mp3' && format !== 'mp4') {
            throw new Error("Invalid format. Only 'mp3' or 'mp4' are supported");
        }

        // Using Vevioz API which is reliable and doesn't require JS scraping
        const apiUrl = format === 'mp3' 
            ? `https://api.vevioz.com/api/button/mp3/${url}` 
            : `https://api.vevioz.com/api/button/mp4/${url}`;

        const response = await axios.get(apiUrl, {
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
            }
        });

        const html = response.data;
        const downloadUrlMatch = html.match(/href="([^"]+)"/);
        
        if (!downloadUrlMatch || !downloadUrlMatch[1]) {
            throw new Error("Failed to extract download link.");
        }

        return {
            format: format,
            title: "YouTube Media",
            download_url: downloadUrlMatch[1]
        };

    } catch (error) {
        // Throw error so dashboard correctly marks it as OFFLINE
        throw new Error(error.message || "Failed to process YouTube link");
    }
}

// ============================================================
// TIKTOK DOWNLOADER
// ============================================================
async function tiktokDl(url) {
    try {
        // Using a generic public TikTok API (tiklydown)
        const response = await axios.get(`https://api.tiklydown.eu.org/api/download?url=${encodeURIComponent(url)}`);
        
        if (!response.data || !response.data.video) {
            throw new Error("Failed to fetch TikTok media");
        }

        return {
            title: response.data.title || "TikTok Video",
            author: response.data.author?.name || "Unknown",
            video_url: response.data.video.noWatermark,
            audio_url: response.data.music?.play || null
        };
    } catch (error) {
        throw new Error(error.message || "Failed to process TikTok link");
    }
}

// ============================================================
// INSTAGRAM DOWNLOADER
// ============================================================
async function instaDl(url) {
    try {
        // Using a public Instagram API wrapper
        const response = await axios.get(`https://api.vevioz.com/api/button/insta?url=${encodeURIComponent(url)}`);
        
        const html = response.data;
        const downloadUrlMatch = html.match(/href="([^"]+)"/);
        
        if (!downloadUrlMatch || !downloadUrlMatch[1]) {
            throw new Error("Failed to extract Instagram media");
        }

        return {
            title: "Instagram Media",
            download_url: downloadUrlMatch[1]
        };
    } catch (error) {
        throw new Error(error.message || "Failed to process Instagram link");
    }
}

// ============================================================
// FACEBOOK DOWNLOADER
// ============================================================
async function fbkDl(url) {
    try {
        // Using a public Facebook API
        const response = await axios.get(`https://api.vevioz.com/api/button/fb?url=${encodeURIComponent(url)}`);
        
        const html = response.data;
        const downloadUrlMatch = html.match(/href="([^"]+)"/);
        
        if (!downloadUrlMatch || !downloadUrlMatch[1]) {
            throw new Error("Failed to extract Facebook media");
        }

        return {
            title: "Facebook Video",
            download_url: downloadUrlMatch[1]
        };
    } catch (error) {
        throw new Error(error.message || "Failed to process Facebook link");
    }
}

// ============================================================
// TWITTER (X) DOWNLOADER
// ============================================================
async function twtDl(url) {
    try {
        // Using a public Twitter API
        const response = await axios.get(`https://api.vevioz.com/api/button/twitter?url=${encodeURIComponent(url)}`);
        
        const html = response.data;
        const downloadUrlMatch = html.match(/href="([^"]+)"/);
        
        if (!downloadUrlMatch || !downloadUrlMatch[1]) {
            throw new Error("Failed to extract Twitter media");
        }

        return {
            title: "Twitter Media",
            download_url: downloadUrlMatch[1]
        };
    } catch (error) {
        throw new Error(error.message || "Failed to process Twitter link");
    }
}

// ============================================================
// EXPORTS (All functions)
// ============================================================
module.exports = {
  ytDl,
  tiktokDl,
  instaDl,
  fbkDl,
  twtDl
};
