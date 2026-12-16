const express = require('express');
const router = express.Router();
const config = require('../config');
const os = require('os');
const fs = require('fs');
const multer = require('multer');

const MAX_UPLOAD_BYTES = Math.min(200, Math.max(1, Number(process.env.UPLOAD_MAX_FILE_SIZE_MB) || 50)) * 1024 * 1024;
const MAX_CONCURRENT_UPLOADS = Math.max(1, Number(process.env.UPLOAD_MAX_CONCURRENT) || 4);

const upload = multer({ dest: os.tmpdir(), limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 } });
let activeUploads = 0;

function limitUploadConcurrency(req, res, next) {
    if (activeUploads >= MAX_CONCURRENT_UPLOADS) {
        return res.status(503).json({ status: 503, success: false, creator: config.creator, error: 'Upload capacity is busy; retry shortly' });
    }
    activeUploads++;
    let released = false;
    const release = () => {
        if (released) return;
        released = true;
        activeUploads = Math.max(0, activeUploads - 1);
    };
    res.once('finish', release);
    res.once('close', release);
    next();
}

// ============================================================
// AI QUOTA & RATE LIMITING (Cloudflare Workers AI protection)
// ============================================================

// Check Cloudflare Workers AI configuration without calling the model
function aiConfigured() {
    const token = (process.env.CLOUDFLARE_AI_TOKEN || process.env.CF_API_TOKEN || '').trim();
    const account = (process.env.CLOUDFLARE_ACCOUNT_ID || '').trim();
    return Boolean(token && account);
}

// Detect Cloudflare daily neuron exhaustion or quota errors
function isAiQuotaError(error) {
    const msg = String(error?.message || error || '').toLowerCase();
    return (
        msg.includes('daily free allocation') ||
        msg.includes('10,000 neurons') ||
        msg.includes('used up your') ||
        msg.includes('upgrade to cloudflare') ||
        msg.includes('quota exceeded') ||
        msg.includes('neuron')
    );
}

// Send a clean 429 instead of leaking Cloudflare's raw AiError stack
function handleAiRouteError(res, error) {
    if (isAiQuotaError(error)) {
        return res.status(429).json({
            status: 429,
            success: false,
            creator: config.creator,
            error: 'AI daily quota exhausted. Please try again after 00:00 UTC.',
            code: 'AI_QUOTA_EXHAUSTED'
        });
    }
    return res.status(500).json({
        status: 500,
        success: false,
        creator: config.creator,
        error: error.message || 'Internal server error'
    });
}

// In-memory per-key / per-IP sliding window rate limiter for AI tools
// Defaults: 30 requests per hour per caller. Override via env vars.
const AI_RATE_LIMIT_MAX = Math.max(1, Number(process.env.AI_RATE_LIMIT_MAX) || 30);
const AI_RATE_LIMIT_WINDOW_MS = Math.max(60000, Number(process.env.AI_RATE_LIMIT_WINDOW_MS) || 60 * 60 * 1000);

const aiRateBuckets = new Map();

function aiRateLimit(req, res, next) {
    // Internal health probes bypass rate limiting (they hit /health anyway)
    if (req.headers['x-kish-internal-probe']) {
        return next();
    }

    const callerId =
        req.headers['x-api-key'] ||
        req.query.apikey ||
        req.ip ||
        'anonymous';

    const now = Date.now();
    let bucket = aiRateBuckets.get(callerId);

    if (!bucket || now - bucket.resetAt >= AI_RATE_LIMIT_WINDOW_MS) {
        bucket = { count: 0, resetAt: now + AI_RATE_LIMIT_WINDOW_MS };
        aiRateBuckets.set(callerId, bucket);
    }

    if (bucket.count >= AI_RATE_LIMIT_MAX) {
        const retryAfterSec = Math.ceil((bucket.resetAt - now) / 1000);
        res.set('Retry-After', String(retryAfterSec));
        return res.status(429).json({
            status: 429,
            success: false,
            creator: config.creator,
            error: `Rate limit exceeded. Max ${AI_RATE_LIMIT_MAX} AI requests per window. Retry in ${retryAfterSec}s.`,
            code: 'RATE_LIMITED'
        });
    }

    bucket.count++;

    // Periodic cleanup to prevent unbounded Map growth
    if (aiRateBuckets.size > 5000) {
        for (const [key, value] of aiRateBuckets) {
            if (now - value.resetAt >= AI_RATE_LIMIT_WINDOW_MS) {
                aiRateBuckets.delete(key);
            }
        }
    }

    next();
}

const {
    createQR,
    removeBg,
    upscaleImage,
    photoEditor,
    ocr,
    toPdf,
    uploadFile,
    dnsCheck,
    httpHeaders,
    serverCheck,
    carbon,
    fancy
} = require('../scrapers/tools');

// ============================================================
// 1. Create QR (GET)
// ============================================================
router.get('/createqr', async (req, res) => {
    try {
        const { query } = req.query;
        if (!query) return res.status(400).json({ status: 400, success: false, creator: config.creator, error: "query parameter is required" });
        const result = await createQR(query);
        res.json({ status: 200, success: true, creator: config.creator, result });
    } catch (error) {
        res.status(500).json({ status: 500, success: false, creator: config.creator, error: error.message });
    }
});

// ============================================================
// 2. Remove BG (GET) — AI-backed (protected)
// ============================================================
router.get('/removebg', aiRateLimit, async (req, res) => {
    try {
        const { url } = req.query;
        if (!url) return res.status(400).json({ status: 400, success: false, creator: config.creator, error: "url parameter is required" });
        const result = await removeBg(url);
        res.json({ status: 200, success: true, creator: config.creator, result });
    } catch (error) {
        handleAiRouteError(res, error);
    }
});

router.get('/removebg/health', (req, res) => {
    res.json({
        status: 200,
        success: true,
        creator: config.creator,
        result: {
            ready: aiConfigured(),
            configured: aiConfigured()
        }
    });
});

// ============================================================
// 3. Image Upscaler (GET) — AI-backed (protected)
// ============================================================
router.get('/imageupscaler', aiRateLimit, async (req, res) => {
    try {
        const { url, model } = req.query;
        if (!url) return res.status(400).json({ status: 400, success: false, creator: config.creator, error: "url parameter is required" });
        const result = await upscaleImage(url, model);
        res.json({ status: 200, success: true, creator: config.creator, result });
    } catch (error) {
        handleAiRouteError(res, error);
    }
});

router.get('/imageupscaler/health', (req, res) => {
    res.json({
        status: 200,
        success: true,
        creator: config.creator,
        result: {
            ready: aiConfigured(),
            configured: aiConfigured()
        }
    });
});

// ============================================================
// 4. Photo Editor (GET) — AI-backed (protected)
// ============================================================
router.get('/photoeditor', aiRateLimit, async (req, res) => {
    try {
        const { url, prompt } = req.query;
        if (!url) return res.status(400).json({ status: 400, success: false, creator: config.creator, error: "url parameter is required" });
        const finalPrompt = prompt || 'enhance this image';
        const result = await photoEditor(url, finalPrompt);
        res.json({ status: 200, success: true, creator: config.creator, result });
    } catch (error) {
        handleAiRouteError(res, error);
    }
});

router.get('/photoeditor/health', (req, res) => {
    res.json({
        status: 200,
        success: true,
        creator: config.creator,
        result: {
            ready: aiConfigured(),
            configured: aiConfigured()
        }
    });
});

// ============================================================
// 5. OCR (GET)
// ============================================================
router.get('/ocr', async (req, res) => {
    try {
        const { url } = req.query;
        if (!url) return res.status(400).json({ status: 400, success: false, creator: config.creator, error: "url parameter is required" });
        const result = await ocr(url);
        res.json({ status: 200, success: true, creator: config.creator, result });
    } catch (error) {
        res.status(500).json({ status: 500, success: false, creator: config.creator, error: error.message });
    }
});

// ============================================================
// 6. Create PDF (GET)
// ============================================================
router.get('/topdf', async (req, res) => {
    try {
        const { query } = req.query;
        if (!query) return res.status(400).json({ status: 400, success: false, creator: config.creator, error: "query parameter is required" });
        const result = await toPdf(query);
        res.json({ status: 200, success: true, creator: config.creator, result });
    } catch (error) {
        res.status(500).json({ status: 500, success: false, creator: config.creator, error: error.message });
    }
});

// ============================================================
// 7. Uploader (POST multipart)
// ============================================================
router.post('/upload', limitUploadConcurrency, upload.single('file'), async (req, res) => {
    try {
        if (!req.file) return res.status(400).json({ status: 400, success: false, creator: config.creator, error: "file is required" });
        const result = await uploadFile(req.file.path, req.file.originalname, req.file.mimetype);
        res.json({ status: 200, success: true, creator: config.creator, result });
    } catch (error) {
        res.status(500).json({ status: 500, success: false, creator: config.creator, error: error.message });
    } finally {
        if (req.file?.path) await fs.promises.rm(req.file.path, { force: true }).catch(() => {});
    }
});

// ============================================================
// 7b. Uploader Health (GET) — for status monitor
// ============================================================
router.get('/upload/health', (req, res) => {
    res.json({
        status: 200,
        success: true,
        creator: config.creator,
        result: {
            ready: true,
            maxUploadMB: MAX_UPLOAD_BYTES / 1024 / 1024,
            maxConcurrent: MAX_CONCURRENT_UPLOADS
        }
    });
});

// ============================================================
// 8. DNS Checker (GET)
// ============================================================
router.get('/dns-check', async (req, res) => {
    try {
        const { domain } = req.query;
        if (!domain) return res.status(400).json({ status: 400, success: false, creator: config.creator, error: "domain parameter is required" });
        const result = await dnsCheck(domain);
        res.json({ status: 200, success: true, creator: config.creator, result });
    } catch (error) {
        res.status(500).json({ status: 500, success: false, creator: config.creator, error: error.message });
    }
});

// ============================================================
// 9. HTTP Headers (GET)
// ============================================================
router.get('/http-headers', async (req, res) => {
    try {
        const { url } = req.query;
        if (!url) return res.status(400).json({ status: 400, success: false, creator: config.creator, error: "url parameter is required" });
        const result = await httpHeaders(url);
        res.json({ status: 200, success: true, creator: config.creator, result });
    } catch (error) {
        res.status(500).json({ status: 500, success: false, creator: config.creator, error: error.message });
    }
});

// ============================================================
// 10. Server Check (GET)
// ============================================================
router.get('/server-check', async (req, res) => {
    try {
        const { url } = req.query;
        if (!url) return res.status(400).json({ status: 400, success: false, creator: config.creator, error: "url parameter is required" });
        const result = await serverCheck(url);
        res.json({ status: 200, success: true, creator: config.creator, result });
    } catch (error) {
        res.status(500).json({ status: 500, success: false, creator: config.creator, error: error.message });
    }
});

// ============================================================
// 11. Carbon (GET + POST)
// ============================================================
router.get('/carbon', async (req, res) => {
    try {
        const { code, theme } = req.query;
        if (!code) return res.status(400).json({ status: 400, success: false, creator: config.creator, error: "code parameter is required" });
        const result = await carbon(code, theme);
        res.json({ status: 200, success: true, creator: config.creator, result });
    } catch (error) {
        res.status(500).json({ status: 500, success: false, creator: config.creator, error: error.message });
    }
});

router.post('/carbon', async (req, res) => {
    try {
        const { code, theme } = req.body;
        if (!code) return res.status(400).json({ status: 400, success: false, creator: config.creator, error: "code parameter is required" });
        const result = await carbon(code, theme);
        res.json({ status: 200, success: true, creator: config.creator, result });
    } catch (error) {
        res.status(500).json({ status: 500, success: false, creator: config.creator, error: error.message });
    }
});

// ============================================================
// 12. Fancy (GET)
// ============================================================
router.get('/fancy', async (req, res) => {
    try {
        const { text } = req.query;
        if (!text) return res.status(400).json({ status: 400, success: false, creator: config.creator, error: "text parameter is required" });
        const result = await fancy(text);
        res.json({ status: 200, success: true, creator: config.creator, result });
    } catch (error) {
        res.status(500).json({ status: 500, success: false, creator: config.creator, error: error.message });
    }
});

// ============================================================
// LIST ALL TOOLS
// ============================================================
router.get('/', (req, res) => {
    res.json({
        status: 200,
        success: true,
        creator: config.creator,
        result: {
            endpoints: [
                { name: 'Create QR', method: 'GET', path: '/api/tools/createqr?query=' },
                { name: 'Remove BG', method: 'GET', path: '/api/tools/removebg?url=' },
                { name: 'Image Upscaler', method: 'GET', path: '/api/tools/imageupscaler?url=' },
                { name: 'Photo Editor', method: 'GET', path: '/api/tools/photoeditor?url=&prompt=' },
                { name: 'OCR', method: 'GET', path: '/api/tools/ocr?url=' },
                { name: 'Create PDF', method: 'GET', path: '/api/tools/topdf?query=' },
                { name: 'Uploader', method: 'POST', path: '/api/tools/upload (multipart)' },
                { name: 'DNS Checker', method: 'GET', path: '/api/tools/dns-check?domain=' },
                { name: 'HTTP Headers', method: 'GET', path: '/api/tools/http-headers?url=' },
                { name: 'Server Check', method: 'GET', path: '/api/tools/server-check?url=' },
                { name: 'Carbon', method: 'GET/POST', path: '/api/tools/carbon' },
                { name: 'Fancy', method: 'GET', path: '/api/tools/fancy?text=' }
            ]
        }
    });
});

module.exports = router;
