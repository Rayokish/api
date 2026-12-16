
'use strict';

const axios = require('axios');

const API_URL = 'https://gen.pollinations.ai/v1/chat/completions';

const MODEL = process.env.DARKGO_MODEL ||
    'google/gemini-2.5-flash-lite:search';

const TIMEOUT = 60000;

function extractSources(content, limit) {
    const sources = new Map();

    // Extract Markdown links.
    const markdownRegex = /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/gi;

    let match;

    while ((match = markdownRegex.exec(content)) !== null) {
        try {
            const url = new URL(match[2]);

            if (!sources.has(url.href)) {
                sources.set(url.href, {
                    title: match[1].trim(),
                    description: 'Source referenced in AI research.',
                    source: url.href
                });
            }
        } catch {}
    }

    // Extract additional plain URLs.
    const urlRegex = /https?:\/\/[^\s<>"')\]]+/gi;

    for (const rawUrl of content.match(urlRegex) || []) {
        try {
            const cleaned = rawUrl.replace(/[.,;!?]+$/, '');
            const url = new URL(cleaned);

            if (!sources.has(url.href)) {
                sources.set(url.href, {
                    title: url.hostname,
                    description: 'Source referenced in AI research.',
                    source: url.href
                });
            }
        } catch {}
    }

    return [...sources.values()].slice(0, limit);
}

async function darkgo(query, limit = 10) {
    if (typeof query !== 'string' || !query.trim()) {
        throw new Error(
            'DarkGo Error: A valid search query is required.'
        );
    }

    const apiKey = process.env.POLLINATIONS_API_KEY;

    if (!apiKey) {
        throw new Error(
            'DarkGo Error: POLLINATIONS_API_KEY is not configured.'
        );
    }

    const searchQuery = query.trim();

    const resultLimit = Math.min(
        20,
        Math.max(1, Number(limit) || 10)
    );

    try {
        const response = await axios.post(
            API_URL,
            {
                model: MODEL,
                messages: [
                    {
                        role: 'system',
                        content: `
You are DarkGo, the web research engine for Kish API.

Your task is to research user queries using your available web search capability.

Instructions:
- Search the web for relevant information.
- Prioritize reliable and authoritative sources.
- Provide factual, current and relevant information.
- Never invent search results or source URLs.
- Clearly explain when information cannot be verified.
- Include clickable Markdown links to sources you actually consulted.
- Include up to ${resultLimit} relevant sources.
- Do not claim to have performed a web search if search was unavailable.

Response format:

## Answer
Provide a direct answer.

## Key Findings
Provide important details.

## Sources
List the sources with their URLs.
                        `.trim()
                    },
                    {
                        role: 'user',
                        content: searchQuery
                    }
                ],
                max_tokens: 2000,
                stream: false
            },
            {
                headers: {
                    'Authorization': `Bearer ${apiKey}`,
                    'Content-Type': 'application/json',
                    'Accept': 'application/json'
                },
                timeout: TIMEOUT,
                maxRedirects: 3
            }
        );

        const data = response.data;

        const content =
            data?.choices?.[0]?.message?.content;

        if (!content || typeof content !== 'string') {
            throw new Error(
                'Pollinations returned an empty or invalid response.'
            );
        }

        const results = extractSources(
            content,
            resultLimit
        );

        return {
            success: true,
            query: searchQuery,
            provider: 'Pollinations',
            model: data.model || MODEL,
            total: results.length,
            response: content,
            source: results[0]?.source || null,
            results
        };

    } catch (error) {
        const status = error.response?.status;

        const apiError =
            error.response?.data?.error?.message ||
            error.response?.data?.error ||
            error.response?.data?.message;

        if (status === 401) {
            throw new Error(
                'DarkGo Error: Invalid Pollinations API key.'
            );
        }

        if (status === 402) {
            throw new Error(
                'DarkGo Error: Pollinations account has insufficient balance or budget.'
            );
        }

        if (status === 403) {
            throw new Error(
                'DarkGo Error: Your Pollinations key does not have permission to use this model.'
            );
        }

        if (status === 429) {
            throw new Error(
                'DarkGo Error: Pollinations rate limit exceeded. Try again later.'
            );
        }

        if (
            error.code === 'ECONNABORTED' ||
            error.code === 'ETIMEDOUT'
        ) {
            throw new Error(
                'DarkGo Error: Pollinations request timed out.'
            );
        }

        throw new Error(
            `DarkGo Error: ${apiError || error.message || 'Pollinations request failed.'}`
        );
    }
}

module.exports = { darkgo };
