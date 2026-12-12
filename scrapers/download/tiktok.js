
const API_URL = 'https://api.interapi.dev/api/v1/tiktok';

// Put your regenerated InterAPI key here
const API_KEY = 'ia_live_364fd4d83cd200cbf865adb195f01f7f8b1e0262af42bba8';

async function tiktokDl(url) {
    if (!url) {
        throw new Error('TikTok URL is required');
    }

    if (!API_KEY || API_KEY === 'PASTE_YOUR_NEW_API_KEY_HERE') {
        throw new Error('InterAPI API key is missing');
    }

    let parsedUrl;

    try {
        parsedUrl = new URL(url);
    } catch {
        throw new Error('Invalid TikTok URL');
    }

    const allowedHosts = [
        'tiktok.com',
        'www.tiktok.com',
        'vt.tiktok.com',
        'vm.tiktok.com'
    ];

    if (!allowedHosts.includes(parsedUrl.hostname.toLowerCase())) {
        throw new Error('Only TikTok URLs are supported');
    }

    try {
        const params = new URLSearchParams({ url });

        const resp = await fetch(`${API_URL}?${params.toString()}`, {
            method: 'GET',
            headers: {
                'X-API-Key': API_KEY,
                'Accept': 'application/json',
                'User-Agent': 'KishAPI/2.0'
            },
            signal: AbortSignal.timeout(60000)
        });

        const responseText = await resp.text();

        let data;

        try {
            data = JSON.parse(responseText);
        } catch {
            data = { error: responseText };
        }

        if (!resp.ok) {
            console.error('[TikTok] InterAPI error:', {
                status: resp.status,
                body: data
            });

            throw new Error(
                data.error ||
                data.message ||
                `InterAPI HTTP ${resp.status}`
            );
        }

        if (data.status !== 'success') {
            console.error('[TikTok] Extraction response:', data);

            throw new Error(
                data.error ||
                data.message ||
                'InterAPI extraction failed'
            );
        }

        const media = Array.isArray(data.media)
            ? data.media
            : [];

        const videos = media.filter(item =>
            item.type === 'video' && item.url
        );

        const hdVideo = videos.find(item =>
            String(item.quality).toUpperCase() === 'HD'
        );

        const sdVideo = videos.find(item =>
            String(item.quality).toUpperCase() === 'SD'
        );

        const videoUrl =
            data.video_hd_url ||
            hdVideo?.url ||
            data.video_url ||
            sdVideo?.url ||
            videos[0]?.url;

        if (!videoUrl) {
            console.error('[TikTok] No video URL in response:', data);
            throw new Error('No downloadable video found in InterAPI response');
        }

        const selectedVideo = hdVideo || videos[0];

        return {
            success: true,
            title: data.title || data.description || 'TikTok Video',
            author: data.author || '',
            video_url: videoUrl,
            download_url: selectedVideo?.download_url || videoUrl,
            thumbnail: data.thumbnail || null,
            music_url: data.music_url || null,
            duration: data.duration_sec || null,
            video_urls: videos.map(item => ({
                quality: item.quality || 'Unknown',
                url: item.url,
                download_url: item.download_url || item.url
            }))
        };

    } catch (error) {
        console.error('[TikTok] Extraction failed:', error.message);
        throw new Error(error.message || 'TikTok extraction failed');
    }
}

module.exports = { tiktokDl };
