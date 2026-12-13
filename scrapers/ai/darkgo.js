const axios = require('axios');

async function darkgo(query) {
    try {
        if (!query) throw new Error("Query is required");
        const url = `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_redirect=1&skip_disambig=1`;
        const response = await axios.get(url);
        const data = response.data;

        if (data.AbstractText) {
            return {
                response: data.AbstractText,
                source: data.AbstractURL || null
            };
        }
        throw new Error('No instant answer found for this query.');
    } catch (error) {
        throw new Error(`DarkGo Error: ${error.message}`);
    }
}

module.exports = { darkgo };
