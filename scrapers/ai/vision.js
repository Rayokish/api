const axios = require('axios');

async function vision(imageUrl, prompt = "Describe this image in detail") {
    try {
        if (!imageUrl) throw new Error("Image URL is required");

        // Pollinations uses an OpenAI-compatible chat endpoint for vision
        const response = await axios.post(
            'https://gen.pollinations.ai/v1/chat/completions',
            {
                model: "openai", // Pollinations model that supports vision
                messages: [
                    {
                        role: "user",
                        content: [
                            { type: "text", text: prompt },
                            { type: "image_url", image_url: { url: imageUrl } }
                        ]
                    }
                ]
            },
            {
                headers: {
                    'Authorization': `Bearer ${process.env.POLLINATIONS_API_KEY}`, // Your sk_ key
                    'Content-Type': 'application/json'
                },
                timeout: 30000
            }
        );

        const reply = response.data?.choices?.[0]?.message?.content;
        if (!reply) throw new Error("No response from Pollinations Vision");

        return { response: reply };
    } catch (error) {
        throw new Error(`Vision Error: ${error.message}`);
    }
}

module.exports = { vision };
