const cors = require('cors');
const path = require('path');
const express = require('express');
const app = express();
const config = require('./config');

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.set('json spaces', 2);

const allowedOrigins = [
    'http://localhost:3000',
    'https://api-yc0x.onrender.com'
];

const corsOptions = {
    origin: (origin, callback) => {
        if (!origin || allowedOrigins.includes(origin)) {
            callback(null, true);
        } else {
            callback(new Error('Not allowed by CORS!'));
        }
    },
};
app.use(cors(corsOptions));

app.use(express.static(path.join(__dirname, 'public')));

const { statusEndpoints, downloaderEndpoints,ephotoEndpoints } = require('./routes');
app.use('/', statusEndpoints);
app.use('/api/download', downloaderEndpoints);
app.use('/api/ephoto', ephotoEndpoints);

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

// Server Start
app.listen(config.port, () => {
    console.log(`✅ Server Live On: http://localhost:${config.port}`);
});
