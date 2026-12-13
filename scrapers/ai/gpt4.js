const axios = require('axios');

async function gpt4(query) {
    try {
        if (!query) throw new Error("Query is required");

        // ✅ Using the new Pollinations endpoint and model name
        const response = await axios.post(
            'https://gen.pollinations.ai/v1/chat/completions',
            {
                model: "openai/gpt-5.4-nano", 
                messages: [{ role: "user", content: query }]
            },
            {
                headers: {
                    // ✅ Passes your secret key from Render
                    'Authorization': `Bearer ${process.env.POLLINATIONS_API_KEY}`,
                    'Content-Type': 'application/json'
                },
                timeout: 30000
            }
        );

        const reply = response.data?.choices?.[0]?.message?.content;

        if (!reply) throw new Error("No response from Pollinations API");

        return { response: reply };
    } catch (error) {
        throw new Error(`GPT-4 Error: ${error.message}`);
    }
}

module.exports = { gpt4 };
