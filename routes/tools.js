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
// 2. Remove BG (GET)
// ============================================================
router.get('/removebg', async (req, res) => {
    try {
        const { url } = req.query;
        if (!url) return res.status(400).json({ status: 400, success: false, creator: config.creator, error: "url parameter is required" });
        const result = await removeBg(url);
        res.json({ status: 200, success: true, creator: config.creator, result });
    } catch (error) {
        res.status(500).json({ status: 500, success: false, creator: config.creator, error: error.message });
    }
});

// ============================================================
// 3. Image Upscaler (GET)
// ============================================================
router.get('/imageupscaler', async (req, res) => {
    try {
        const { url, model } = req.query;
        if (!url) return res.status(400).json({ status: 400, success: false, creator: config.creator, error: "url parameter is required" });
        const result = await upscaleImage(url, model);
        res.json({ status: 200, success: true, creator: config.creator, result });
    } catch (error) {
        res.status(500).json({ status: 500, success: false, creator: config.creator, error: error.message });
    }
});

// ============================================================
// 4. Photo Editor (GET)
// ✅ Added default prompt so monitor/health check works
// ============================================================
router.get('/photoeditor', async (req, res) => {
    try {
        const { url, prompt } = req.query;
        if (!url) return res.status(400).json({ status: 400, success: false, creator: config.creator, error: "url parameter is required" });
        const finalPrompt = prompt || 'enhance this image';
        const result = await photoEditor(url, finalPrompt);
        res.json({ status: 200, success: true, creator: config.creator, result });
    } catch (error) {
        res.status(500).json({ status: 500, success: false, creator: config.creator, error: error.message });
    }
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
// 7b. Uploader Health (GET) — for the status monitor
// ✅ Lightweight check that doesn't require a file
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
