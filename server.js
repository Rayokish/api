const cors = require('cors');
const path = require('path');
const express = require('express');
const app = express();
const config = require('./config');

// ✅ Request counter (fills totalRequests in status.json)
const requestCounter = require('./middleware/requestCounter');

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.set('json spaces', 2);

// ✅ Count every real request (skips self-pings + /status)
app.use(requestCounter);

// ✅ CORS with your live domain
const allowedOrigins = [
    'http://localhost:3000',
    'http://localhost:5000',
    'https://api.kishtech.co.ke',
    'https://www.kishtech.co.ke',
    'https://kishtech.co.ke',
    'https://api-yc0x.onrender.com'
];

const corsOptions = {
    origin: (origin, callback) => {
        if (!origin || allowedOrigins.includes(origin)) {
            callback(null, true);
        } else {
            console.warn(`CORS blocked origin: ${origin}`);
            callback(new Error('Not allowed by CORS!'));
        }
    },
};
app.use(cors(corsOptions));

// Serve static files (CSS, JS, etc. from the public folder)
app.use(express.static(path.join(__dirname, 'public')));

// ============================================================
// ✅ CLEAN URL ROUTES (No .html extension)
// ============================================================
app.get('/downloader', (req, res) => {
    res.sendFile(path.join(__dirname, 'public/downloader'));
});

app.get('/ephoto', (req, res) => {
    res.sendFile(path.join(__dirname, 'public/ephoto'));
});

app.get('/ai', (req, res) => {
    res.sendFile(path.join(__dirname, 'public/ai'));
});

app.get('/docs', (req, res) => {
    res.sendFile(path.join(__dirname, 'public/docs'));
});

// ============================================================
// API ROUTES WITH SAFETY CHECKS
// ============================================================
// ✅ FIXED: Added aiEndpoints to the destructuring
const { statusEndpoints, downloaderEndpoints, ephotoEndpoints, aiEndpoints } = require('./routes');

if (typeof statusEndpoints === 'function') {
    app.use('/', statusEndpoints);
} else {
    console.error('❌ CRITICAL ERROR: statusEndpoints is not a valid router. Check routes/status.js!');
}

if (typeof downloaderEndpoints === 'function') {
    app.use('/api/download', downloaderEndpoints);
} else {
    console.error('❌ CRITICAL ERROR: downloaderEndpoints is not a valid router. Check routes/downloader.js!');
}

if (typeof ephotoEndpoints === 'function') {
    app.use('/api/ephoto', ephotoEndpoints);
} else {
    console.error('❌ CRITICAL ERROR: ephotoEndpoints is not a valid router. Check routes/ephoto.js!');
}

// ✅ ADDED: Mount the AI routes
if (typeof aiEndpoints === 'function') {
    app.use('/api/ai', aiEndpoints);
} else {
    console.error('❌ CRITICAL ERROR: aiEndpoints is not a valid router. Check routes/ai.js!');
}

// ✅ JSON 404 for API routes (before HTML fallback)
app.use('/api', (req, res) => {
    res.status(404).json({
        status: 404,
        success: false,
        creator: config.creator,
        result: {
            error: `Endpoint ${req.originalUrl} not found`
        }
    });
});

// HTML 404 for everything else
app.use((req, res) => {
    res.status(404).sendFile(path.join(__dirname, 'public/404/index.html'));
});

// Global Error Handler
app.use((err, req, res, next) => {
    console.error(err.stack);
    res.status(500).json({
        status: 500,
        success: false,
        creator: config.creator,
        result: {
            error: err.message || 'Internal Server Error',
        },
    });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, '0.0.0.0', () => {
    console.log(`✅ Server Live On: http://localhost:${PORT}`);
});
