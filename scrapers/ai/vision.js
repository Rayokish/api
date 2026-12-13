const axios = require('axios');
const { GoogleGenerativeAI } = require("@google/generative-ai");

const GEMINI_API_KEY = process.env.GEMINI_API_KEY || "AIzaSyCx9mTjPhylwXwLH5Z2yYVoUUDW1MZ47u0";
const genAI = new GoogleGenerativeAI(GEMINI_API_KEY);

async function vision(imageUrl, prompt = "Describe this image in detail") {
    try {
        if (!imageUrl) throw new Error("Image URL is required");

        const imageResponse = await axios.get(imageUrl, { responseType: 'arraybuffer' });
        const base64Image = Buffer.from(imageResponse.data, 'binary').toString('base64');
        const mimeType = imageResponse.headers['content-type'];

        const model = genAI.getGenerativeModel({ model: 'gemini-2.5-flash' });
        const result = await model.generateContent({
            contents: [{
                role: 'user',
                parts: [
                    { text: prompt },
                    { inlineData: { data: base64Image, mimeType: mimeType } }
                ]
            }]
        });
        
        return { response: result.response.text() };
    } catch (error) {
        throw new Error(`Vision Error: ${error.message}`);
    }
}

module.exports = { vision };
