const axios = require("axios");
const cheerio = require("cheerio");
const qs = require("querystring");

async function fbkDl(facebookUrl) {
  try {
    if (!facebookUrl) {
      throw new Error("url parameter is required");
    }

    const postData = qs.stringify({
      k_exp: "",
      k_token: "",
      q: facebookUrl,
      lang: "en"
    });

    const { data } = await axios.post(
      "https://fbdown.net/download.php",
      postData,
      {
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          "user-agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36"
        },
        timeout: 10000 // 10 seconds timeout
      }
    );

    const $ = cheerio.load(data);

    const hd = $("#hdlink").attr("href");
    const sd = $("#sdlink").attr("href");

    // If we couldn't find the links, throw an error so the API returns 500
    if (!hd && !sd) {
      throw new Error("Failed to extract Facebook video links. The video might be private or the scraper is blocked.");
    }

    // Return a clean format matching your other endpoints
    return {
      title: "Facebook Video",
      hd: hd || null,
      sd: sd || null,
      download_url: hd || sd
    };

  } catch (error) {
    // Throw the error so routes/downloader.js catches it and returns Status 500
    throw new Error(error.message || "Failed to process Facebook link");
  }
}

module.exports = { fbkDl };
