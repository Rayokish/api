'use strict';

const path = require('path');
const fs = require('fs');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const swaggerUi = require('swagger-ui-express');
const yaml = require('yaml');
const config = require('./config');
const logger = require('./utils/logger');
const { requestLogger, apiKey, notFound, errorHandler } = require('./middleware');
const downloadRoutes = require('./routes/download.routes');
const mediaRoutes = require('./routes/media.routes');
const utilityRoutes = require('./routes/utility.routes');
const developerRoutes = require('./routes/developer.routes');
const statusRoutes = require('./routes/status.routes');

const app = express();
app.disable('x-powered-by');
if (config.app.trustProxy) app.set('trust proxy', config.app.trustProxy);
app.use(requestLogger);
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(cors({
  origin(origin, callback) {
    if (!origin || config.cors.allowAll || config.cors.origins.includes(origin)) return callback(null, true);
    return callback(new Error('Origin is not allowed by CORS'));
  },
  methods: ['GET', 'HEAD', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'X-API-Key', 'X-Request-Id'],
  maxAge: 600,
}));
app.use(express.json({ limit: config.security.bodyLimit, strict: true }));
app.use(express.urlencoded({ extended: false, limit: config.security.bodyLimit, parameterLimit: 100 }));

const generalLimiter = rateLimit({ windowMs: config.security.rateLimit.windowMs, max: config.security.rateLimit.max, standardHeaders: 'draft-7', legacyHeaders: false, message: { success: false, status: 429, creator: config.app.creator, error: { code: 'RATE_LIMITED', message: 'Too many requests; retry later' } } });
const downloadLimiter = rateLimit({ windowMs: config.security.rateLimit.windowMs, max: config.security.rateLimit.downloadMax, standardHeaders: 'draft-7', legacyHeaders: false });
const imageLimiter = rateLimit({ windowMs: config.security.rateLimit.windowMs, max: config.security.rateLimit.imageMax, standardHeaders: 'draft-7', legacyHeaders: false });
app.use(generalLimiter);
app.use('/api/download', apiKey, downloadLimiter, downloadRoutes);
app.use('/api', apiKey, imageLimiter, mediaRoutes);
app.use('/api', apiKey, utilityRoutes);
app.use('/api', apiKey, developerRoutes);
app.use('/', statusRoutes);

const specPath = path.join(__dirname, '..', 'docs', 'openapi.yaml');
if (fs.existsSync(specPath)) {
  try {
    const spec = yaml.parse(fs.readFileSync(specPath, 'utf8'));
    app.get('/docs/openapi.yaml', (req, res) => res.type('text/yaml').sendFile(specPath));
    app.use('/docs', swaggerUi.serve, swaggerUi.setup(spec, { explorer: true, customSiteTitle: 'GHOST API Documentation' }));
  } catch (error) {
    logger.error('OpenAPI specification could not be loaded', { message: error.message });
  }
}
app.get('/', (req, res) => {
  const landing = path.join(__dirname, '..', 'public', 'landing', 'index.html');
  const legacy = path.join(__dirname, '..', 'public', 'index.html');
  res.sendFile(fs.existsSync(landing) ? landing : legacy);
});
app.get('/home', (req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'home', 'index.html')));
app.get('/changelog', (req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'changelog', 'index.html')));
app.get('/contact', (req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'contact', 'index.html')));
app.use('/dashboard', express.static(path.join(__dirname, '..', 'public', 'dashboard')));
app.use('/public', express.static(path.join(__dirname, '..', 'public')));
app.use(notFound);
app.use(errorHandler);

module.exports = app;
