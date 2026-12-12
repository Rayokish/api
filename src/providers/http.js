'use strict';

const axios = require('axios');
const config = require('../config');

const client = axios.create({
  timeout: config.providers.timeoutMs,
  maxContentLength: 8 * 1024 * 1024,
  maxBodyLength: 2 * 1024 * 1024,
  maxRedirects: 4,
  headers: {
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
    Accept: 'application/json, text/plain, */*',
  },
});

module.exports = { client };
