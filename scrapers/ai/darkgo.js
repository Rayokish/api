
'use strict';

const axios = require('axios');

const API_URL = 'https://gen.pollinations.ai/v1/chat/completions';

const MODEL =
    process.env.DARKGO_MODEL ||
    'community/YoannDev90/vercel-nemotron-3.5-lightning:free';

const TIMEOUT = 60000;

function cleanText(value) {
    return String(value || '').trim();
}

function extractSources(content, limit = 10) {
    const sources = new Map();

    // Extract Markdown links.
    const markdownRegex =
        /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/gi;

    let match;

    while ((match = markdownRegex.exec(content)) !== null) {
        try {
            const url = new URL(match[2]);

            if (!sources.has(url.href)) {
                sources.set(url.href, {
                    title: cleanText(match[1]),
                    description: 'Source referenced in research.',
                    source: url.href
                });
            }
        } catch {}
    }

    // Extract plain URLs.
    const urlRegex = /https?:\/\/[^\s<>"')\]]+/gi;

    for (const raw of content.match(urlRegex) || []) {
        try {
            const url = new URL(raw.replace(/[.,;!?]+$/, ''));

            if (!sources.has(url.href)) {
                sources.set(url.href, {
                    title: url.hostname,
                    description: 'Source referenced in research.',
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
            'DarkGo Error: POLLINATIONS_API_KEY is missing.'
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
You are DarkGo, an AI research assistant for Kish API.

Answer the user's question accurately and clearly.

RULES:
1. Provide factual, relevant and useful answers.
2. Never invent facts, statistics or URLs.
3. If you cannot verify information, say so.
4. Do not pretend to have performed live web searches.
5. Only provide source links when you genuinely know the source.
6. Do not invent search results.
7. Use clear Markdown formatting.
8. Keep answers concise but informative.

RESPONSE FORMAT:

## Answer
Give a direct answer.

## Key Information
Explain important details.

## Sources
Include relevant source links only when available.
                        `.trim()
                    },
                    {
                        role: 'user',
                        content: searchQuery
                    }
                ],
                temperature: 0.3,
                max_tokens: 2000,
                stream: false
            },
            {
                headers: {
                    Authorization: `Bearer ${apiKey}`,
                    'Content-Type': 'application/json',
                    Accept: 'application/json'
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
                'Pollinations returned an empty response.'
            );
        }

        // Detect account and billing errors returned as HTTP 200.
        if (
            /paid balance|insufficient balance|top up your account|more than your paid balance/i.test(content)
        ) {
            const error = new Error(
                'Pollinations account has insufficient balance for this model.'
            );

            error.status = 402;
            throw error;
        }

        if (
            /rate limit exceeded|too many requests/i.test(content) &&
            content.length < 1000
        ) {
            const error = new Error(
                'Pollinations rate limit exceeded.'
            );

            error.status = 429;
            throw error;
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
        if (error.status) {
            throw new Error(`DarkGo Error: ${error.message}`);
        }

        const status = error.response?.status;

        const apiError =
            error.response?.data?.error?.message ||
            error.response?.data?.message ||
            error.message;

        if (status === 401) {
            throw new Error(
                'DarkGo Error: Invalid Pollinations API key.'
            );
        }

        if (status === 402) {
            throw new Error(
                'DarkGo Error: Pollinations balance is insufficient.'
            );
        }

        if (status === 403) {
            throw new Error(
                'DarkGo Error: Model access denied.'
            );
        }

        if (status === 429) {
            throw new Error(
                'DarkGo Error: Pollinations rate limit exceeded.'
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
            `DarkGo Error: ${apiError}`
        );
    }
}

module.exports = { darkgo };
