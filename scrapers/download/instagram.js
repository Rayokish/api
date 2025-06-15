const cheerio = require("cheerio");
const fetch = (...args) => import('node-fetch').then(({default: fetch}) => fetch(...args));

 async function instaDl(url) {
    if (!url) {
      throw new Error("URL is required");
    }
    
    try {
      const response = await fetch("https://snapdownloader.com/tools/instagram-downloader/download?url=" + encodeURIComponent(url), {
        method: "GET",
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36",
          Referer: "https://snapdownloader.com/"
        }
      });
      
      if (!response.ok) {
        throw new Error("HTTP Error! Status: " + response.status);
      }
      
      const html = await response.text();
      const $ = cheerio.load(html);
      
      const videoUrl = $("#dlsection > div > div > div.row.equal > div > div > div:nth-child(3) > a").attr("href");
      const thumbnailUrl = $("#dlsection > div > div > div.row.equal > div > div > div:nth-child(4) > a").attr("href");
      
      if (!videoUrl) {
        throw new Error("Failed to find the download link!");
      }
      
      return {
          thumbnail: thumbnailUrl || null,
          download_url: videoUrl || null,
      };
    } catch (error) {
      console.error("Error fetching the Instagram video:", error.message);
      const response = {
        error: error.message
      };
      return response;
    }
  }

module.exports = { instaDl };
