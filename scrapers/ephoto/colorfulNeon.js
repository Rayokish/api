const axios = require("axios")
const cheerio = require("cheerio")

async function colorfulNeonEffect(text) {

const BASE = "https://en.ephoto360.com"
const PAGE = BASE + "/create-colorful-neon-light-text-effects-online-797.html"

try {

const client = axios.create({
headers: {
"User-Agent": "Mozilla/5.0",
"Accept": "text/html,application/xhtml+xml",
}
})

/*
STEP 1
Load page
*/

const res = await client.get(PAGE)

const $ = cheerio.load(res.data)

const token = $('input[name="_token"]').val()

if (!token) throw "Token not found"

/*
STEP 2
Create image
*/

const form = new URLSearchParams()

form.append("_token", token)
form.append("text[]", text)
form.append("submit", "GO")

const create = await client.post(
BASE + "/effect/create-image",
form.toString(),
{
headers:{
"Content-Type":"application/x-www-form-urlencoded",
Referer: PAGE
}
}
)

/*
STEP 3
Open result page
*/

const result = await client.get(create.request.res.responseUrl)

const $$ = cheerio.load(result.data)

let image = $$("div#result img").attr("src")

if(!image) throw "Image not found"

if(!image.startsWith("http")) image = BASE + image

return image

}
catch(err){
throw new Error("Ephoto360 Error: " + err)
}

}

module.exports = { colorfulNeonEffect }
