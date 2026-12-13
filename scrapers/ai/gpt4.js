const axios = require('axios');

async function gpt4(query) {
    try {
        if (!query) throw new Error("Query is required");
        const url = `https://text.pollinations.ai/${encodeURIComponent(query)}?model=gpt-4`;
        const res = await axios.get(url, { timeout: 30000 });
        return { response: res.data.trim() };
    } catch (error) {
        throw new Error(`GPT-4 Error: ${error.message}`);
    }
}

module.exports = { gpt4 };
