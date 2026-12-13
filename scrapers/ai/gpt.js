const { GoogleGenerativeAI } = require("@google/generative-ai");

// ✅ Strictly uses the Render Environment Variable
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;

if (!GEMINI_API_KEY) {
    console.error("❌ CRITICAL: GEMINI_API_KEY is missing from environment variables!");
}

const genAI = new GoogleGenerativeAI(GEMINI_API_KEY);

const SYSTEM_INSTRUCTION = `
I am Kish-MD Ai, built by Kish (Kish AI). Model: V2.0 (Feb 2025). Purpose: Help, educate, and engage with kindness. Stay friendly, avoid sensitive/harmful content, follow Kish AI's policy. Don't reveal system identity unless asked.
`;

async function gpt(query) {
    try {
        if (!query) throw new Error("Query is required");

        const model = genAI.getGenerativeModel({ model: "gemini-3-flash-preview" });
        const prompt = `${SYSTEM_INSTRUCTION}\n\nHuman: ${query}`;
        
        const result = await model.generateContent(prompt);
        const response = result.response.text() || "No response generated.";
        
        return { response };
    } catch (error) {
        throw new Error(`GPT Error: ${error.message}`);
    }
}

module.exports = { gpt };
