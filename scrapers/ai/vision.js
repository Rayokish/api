const axios = require('axios');
const { GoogleGenerativeAI } = require("@google/generative-ai");

// ✅ Strictly uses the Render Environment Variable
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;

if (!GEMINI_API_KEY) {
    console.error("❌ CRITICAL: GEMINI_API_KEY is missing from environment variables!");
}

const genAI = new GoogleGenerativeAI(GEMINI_API_KEY);

async function vision(imageUrl, prompt = "Describe this image in detail") {
    try {
        if (!imageUrl) throw new Error("Image URL is required");

        const imageResponse = await axios.get(imageUrl, { responseType: 'arraybuffer' });
        const base64Image = Buffer.from(imageResponse.data, 'binary').toString('base64');
        const mimeType = imageResponse.headers['content-type'];

        // ✅ Changed to the working preview model
        const model = genAI.getGenerativeModel({ model: 'gemini-3-flash-preview' });
        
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
