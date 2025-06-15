const express = require('express');
const app = express();
app.use(express.json());
app.set('json spaces', 2);
app.use(cors());
const path = require('path');
const config = require('./config');
app.use(express.urlencoded({ extended: true }));

connectDB();
//====================================================

const {
    statusEndpoint,
    downloaderEndpoints } = require('./routes');


app.use('/', statusEndpoint);
app.use('/api/download', downloaderEndpoints);


app.use(express.static(path.join(__dirname, 'public')))
//====================================================

const allowedOrigins = [
    'http://localhost:3000',
    'https://api.giftedtech.web.id'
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
app.use((err, req, res, next) => {
    res.status(500).json({
        status: 500,
        success: false,
        creator: config.creator,
        result: {
            error: err.message || 'Internal Server Error',
        },
    });
});
//====================================================


app.use((req, res, next) => {
  res.status(404).sendFile(path.join(__dirname, 'public/404/index.html'))
})


app.listen(config.port, () => {
    console.log(`✅ Server Live On: http://localhost:${config.port}`);
});
