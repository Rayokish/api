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
        }
      }
    );

    const $ = cheerio.load(data);

    const hd = $("#hdlink").attr("href");
    const sd = $("#sdlink").attr("href");

    if (!hd && !sd) {
      return {
        success: false,
        message: "Video not found"
      };
    }

    return {
      success: true,
      hd,
      sd
    };
  } catch (error) {
    return {
      success: false,
      error: error.message
    };
  }
}

module.exports = { fbkDl };
