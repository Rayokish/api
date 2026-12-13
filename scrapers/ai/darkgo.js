const axios = require('axios');

async function darkgo(query) {
    try {
        if (!query) throw new Error("Query is required");

        const url = `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_redirect=1&skip_disambig=1`;
        
        // Adding a user-agent helps sometimes, and a timeout so it doesn't hang forever
        const response = await axios.get(url, {
            headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
            timeout: 10000 
        });
        
        const data = response.data;

        if (data.AbstractText) {
            return {
                response: data.AbstractText,
                source: data.AbstractURL || null
            };
        }
        
        // If it connects but no answer is found
        throw new Error('No instant answer found for this query.');

    } catch (error) {
        // If Render blocks it, we throw the exact error so you can see it in the dashboard
        throw new Error(`DarkGo Error: ${error.message}`);
    }
}

module.exports = { darkgo };
