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

app.use(express.static(path.join(__dirname, 'public')));

const { statusEndpoints, downloaderEndpoints, ephotoEndpoints } = require('./routes');
app.use('/', statusEndpoints);
app.use('/api/download', downloaderEndpoints);
app.use('/api/ephoto', ephotoEndpoints);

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

app.listen(config.port, () => {
    console.log(`✅ Server Live On: http://localhost:${config.port}`);
});
