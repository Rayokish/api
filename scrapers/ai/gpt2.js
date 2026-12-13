const axios = require('axios');

async function gpt2(query, user = "default") {
    try {
        if (!query) throw new Error("Query is required");

        // ✅ Using Pollinations OpenAI-compatible endpoint
        const response = await axios.post(
            'https://gen.pollinations.ai/v1/chat/completions',
            {
                model: "openai", // Pollinations routes this to a capable model
                messages: [
                    { role: "user", content: query }
                ]
            },
            {
                headers: {
                    // ✅ Requires your Pollinations secret key (sk_...)
                    'Authorization': `Bearer ${process.env.POLLINATIONS_API_KEY}`,
                    'Content-Type': 'application/json'
                },
                timeout: 30000
            }
        );

        const reply = response.data?.choices?.[0]?.message?.content;

        if (!reply) throw new Error("No response from Pollinations API");

        // Return the same structure your route expects
        return { user, query, response: reply };

    } catch (error) {
        throw new Error(`GPT-2 Error: ${error.message}`);
    }
}

module.exports = { gpt2 };
