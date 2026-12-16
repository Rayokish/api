'use strict';

require('dotenv').config();
const cors = require('cors');
const path = require('path');
const express = require('express');
const app = express();
const config = require('./config');
const requestCounter = require('./middleware/requestCounter');
const apiKeyAuth = require('./middleware/apiKeyAuth');
const statusMonitor = require('./middleware/statusMonitor');
const healthObserver = require('./middleware/healthObserver');
const runtimeStats = require('./services/runtimeStats');
const adminEndpoints = require('./routes/admin');

app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
});
app.use(express.json({ limit: '32kb' }));
app.use(express.urlencoded({ extended: true, limit: '32kb' }));
app.set('json spaces', 2);
app.use(requestCounter);

const allowedOrigins = [
    'http://localhost:3000', 'http://localhost:5000',
    'https://api.kishtech.co.ke', 'https://www.kishtech.co.ke',
    'https://kishtech.co.ke', 'https://api-yc0x.onrender.com'
];
app.use(cors({ origin: (origin, callback) => {
    if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
    callback(new Error('Not allowed by CORS!'));
} }));

app.use(express.static(path.join(__dirname, 'public')));
for (const page of ['downloader', 'ephoto', 'ai', 'upload','docs']) {
    app.get(`/${page}`, (req, res) => res.sendFile(path.join(__dirname, 'public', page, 'index.html')));
}

const { statusEndpoints, downloaderEndpoints, ephotoEndpoints, aiEndpoints, toolsEndpoints } = require('./routes');
app.use('/', statusEndpoints);
app.use('/admin', adminEndpoints);
// This boundary protects current and any future /api routes. Only explicit public
// API health checks are allowed by middleware/apiKeyAuth's allowlist.
app.use('/api', apiKeyAuth);
app.use('/api', healthObserver);
app.use('/api/download', downloaderEndpoints);
app.use('/api/ephoto', ephotoEndpoints);
app.use('/api/ai', aiEndpoints);
app.use('/api/tools', toolsEndpoints); 
app.use('/api', (req, res) => res.status(404).json({
    status: 404, success: false, creator: config.creator,
    result: { error: `Endpoint ${new URL(req.originalUrl, 'http://localhost').pathname} not found` }
}));
app.use((req, res) => res.status(404).sendFile(path.join(__dirname, 'public/404/index.html')));
app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    // Never log the URL, query, headers, or request body: each may contain secrets.
    console.error('Unhandled request error:', err.message);
    const status = err.status && err.status >= 400 && err.status < 600 ? err.status : 500;
    res.status(status).json({
        status, success: false, creator: config.creator,
        result: { error: status === 413 ? 'Request body too large' : 'Internal Server Error' }
    });
});

app.locals.initialized = true;
statusMonitor.setApp(app);
runtimeStats.start();
statusMonitor.start(app);

if (require.main === module) {
    const PORT = process.env.PORT || 3000;
    app.listen(PORT, '0.0.0.0', () => console.log(`Server listening on port ${PORT}`));
}
module.exports = app;
