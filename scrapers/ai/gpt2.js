const { GoogleGenerativeAI } = require("@google/generative-ai");

const GEMINI_API_KEY = process.env.GEMINI_API_KEY || "AIzaSyCx9mTjPhylwXwLH5Z2yYVoUUDW1MZ47u0";
const genAI = new GoogleGenerativeAI(GEMINI_API_KEY);

const chatHistories = new Map();

async function gpt2(query, user = "default") {
    try {
        if (!query) throw new Error("Query is required");

        if (!chatHistories.has(user)) {
            chatHistories.set(user, []);
        }
        const history = chatHistories.get(user);

        const model = genAI.getGenerativeModel({ model: "gemini-2.5-flash" });
        const chat = model.startChat({ history });

        const result = await chat.sendMessage(query);
        const reply = result.response.text();

        history.push({ role: "user", parts: [{ text: query }] });
        history.push({ role: "model", parts: [{ text: reply }] });
        
        if (history.length > 20) history.splice(0, history.length - 20);

        return { user, query, response: reply };
    } catch (error) {
        throw new Error(`GPT-2 Error: ${error.message}`);
    }
}

module.exports = { gpt2 };
