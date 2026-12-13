
const axios = require('axios');

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

function getRelatedTopic(topics = []) {
    for (const topic of topics) {
        if (topic.Text && topic.FirstURL) {
            return {
                response: topic.Text,
                source: topic.FirstURL
            };
        }

        if (Array.isArray(topic.Topics)) {
            const nested = getRelatedTopic(topic.Topics);
            if (nested) return nested;
        }
    }

    return null;
}

async function darkgo(query) {
    if (typeof query !== 'string' || !query.trim()) {
        throw new Error('DarkGo Error: A valid search query is required.');
    }

    const searchQuery = query.trim();

    const config = {
        params: {
            q: searchQuery,
            format: 'json',
            no_redirect: 1,
            skip_disambig: 1
        },
        headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36',
            'Accept': 'application/json'
        },
        timeout: 30000,
        maxRedirects: 5
    };

    let lastError;

    // Initial attempt + 2 retries
    for (let attempt = 0; attempt < 3; attempt++) {
        try {
            const response = await axios.get(
                'https://api.duckduckgo.com/',
                config
            );

            const data = response.data;

            if (!data || typeof data !== 'object') {
                throw new Error('Invalid response received from DuckDuckGo.');
            }

            // Direct instant answer
            if (data.AbstractText) {
                return {
                    response: data.AbstractText,
                    source: data.AbstractURL || null
                };
            }

            // Direct answer
            if (data.Answer) {
                return {
                    response: data.Answer,
                    source: data.AbstractURL || null
                };
            }

            // Definition
            if (data.Definition) {
                return {
                    response: data.Definition,
                    source: data.DefinitionURL || null
                };
            }

            // Related topics fallback
            const related = getRelatedTopic(data.RelatedTopics);

            if (related) {
                return related;
            }

            // A successful request can still have no answer
            throw new Error(
                'No instant answer found. Try a more specific query.'
            );

        } catch (error) {
            lastError = error;

            // Do not retry when the provider successfully returned
            // a response but had no instant answer.
            if (
                error.message &&
                error.message.includes('No instant answer found')
            ) {
                throw new Error(`DarkGo Error: ${error.message}`);
            }

            const status = error.response?.status;

            const retryable =
                error.code === 'ECONNABORTED' ||
                error.code === 'ETIMEDOUT' ||
                error.code === 'ECONNRESET' ||
                error.code === 'EAI_AGAIN' ||
                error.code === 'ENOTFOUND' ||
                !status ||
                status === 429 ||
                status >= 500;

            if (!retryable || attempt === 2) {
                break;
            }

            await sleep(1000 * (attempt + 1));
        }
    }

    const status = lastError?.response?.status;

    if (lastError?.code === 'ECONNABORTED' ||
        lastError?.code === 'ETIMEDOUT') {
        throw new Error('DarkGo Error: DuckDuckGo timed out after 3 attempts.');
    }

    if (status === 403) {
        throw new Error('DarkGo Error: DuckDuckGo blocked the request (403).');
    }

    if (status === 429) {
        throw new Error('DarkGo Error: DuckDuckGo rate limited the request (429).');
    }

    throw new Error(
        `DarkGo Error: ${lastError?.message || 'Unknown provider error'}`
    );
}

module.exports = { darkgo };
