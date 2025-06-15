const cheerio = require('cheerio');
const fetch = (...args) => import('node-fetch').then(({default: fetch}) => fetch(...args));

async function fbkDl(url) {
  if (!url) {
    throw new Error("URL is required");
  }
  
  const params = new URLSearchParams();
  params.append("URLz", url);
  
  try {
    const response = await fetch("https://fdown.net/download.php", {
      method: "POST",
      body: params
    });
    
    if (!response.ok) {
      throw new Error("HTTP Error! Status: " + response.status);
    }
    
    const html = await response.text();
    const $ = cheerio.load(html);
    
    const title = $("div.lib-row.lib-header").text().trim();
   // const desc = $("div.lib-row.lib-desc:nth-child(2)").text().replace("Description:", "").trim();
    const duration = $("div.lib-row.lib-desc:nth-child(3)").text().replace("Duration:", "").trim();
    const image = $("div.col-xs-6.col-xs-offset-3.no-padding.lib-item > div > div > div:nth-child(1) > img").attr("src");
    const sdUrl = $("#sdlink").attr("href") || null;
    const hdUrl = $("#hdlink").attr("href") || null;
    
    if (!sdUrl && !hdUrl) {
      throw new Error("Invalid Facebook URL ❗");
    }
    
    return {
      title: title || 'No Video Title',
      duration: duration,
      thumbnail: image || 'No Thumbnail',
      sd_video: sdUrl,
      hd_video: hdUrl,
    };
  } catch (error) {
    console.error("Error fetching the Facebook video:", error.message);
    const response = {
      error: error.message
    };
    return response;
  }
}

module.exports = { fbkDl };
