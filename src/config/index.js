'use strict';

const path = require('path');
const crypto = require('crypto');

require('dotenv').config({ path: path.join(process.cwd(), '.env') });

const pkg = require('../../package.json');

function list(value, fallback = []) {
  if (!value) return fallback;
  return String(value)
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function integer(value, fallback) {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function boolean(value, fallback = false) {
  if (value === undefined || value === null || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase());
}

const env = process.env;
const nodeEnv = env.NODE_ENV || 'development';
const isProduction = nodeEnv === 'production';

const tokenSecret =
  env.DOWNLOAD_TOKEN_SECRET ||
  crypto.randomBytes(32).toString('hex');

module.exports = {
  app: {
    name: 'GHOST API',
    version: pkg.version,
    env: nodeEnv,
    isProduction,
    creator: env.CREATOR || 'Ghost',
    port: integer(env.PORT, 3000),
    trustProxy: integer(env.TRUST_PROXY, 1),
    publicBaseUrl: (env.PUBLIC_BASE_URL || '').replace(/\/+$/, ''),
  },
  cors: {
    origins: list(env.CORS_ORIGINS, [
      'https://api.kishtech.co.ke',
      'https://api-yc0x.onrender.com',
      'http://localhost:3000',
      'http://localhost:5173',
    ]),
    allowAll: (env.CORS_ORIGINS || '').trim() === '*',
  },
  security: {
    apiKey: env.API_KEY || '',
    bodyLimit: env.BODY_LIMIT || '100kb',
    rateLimit: {
      windowMs: integer(env.RATE_LIMIT_WINDOW_MS, 60_000),
      max: integer(env.RATE_LIMIT_MAX, 120),
      downloadMax: integer(env.RATE_LIMIT_DOWNLOAD_MAX, 30),
      imageMax: integer(env.RATE_LIMIT_IMAGE_MAX, 20),
      creativeMax: integer(env.RATE_LIMIT_CREATIVE_MAX, 60),
    },
    allowedPorts: list(env.ALLOWED_PUBLIC_PORTS, ['80', '443']).map(Number),
    maxRemoteBytes: integer(env.MAX_REMOTE_BYTES, 12 * 1024 * 1024),
    maxRedirects: integer(env.MAX_REDIRECTS, 3),
  },
  providers: {
    timeoutMs: integer(env.PROVIDER_TIMEOUT_MS, 15_000),
    retries: integer(env.PROVIDER_RETRIES, 1),
    failureThreshold: integer(env.PROVIDER_FAILURE_THRESHOLD, 3),
    cooldownMs: integer(env.PROVIDER_COOLDOWN_MS, 60_000),
    maxCooldownMs: integer(env.PROVIDER_MAX_COOLDOWN_MS, 15 * 60_000),
    cacheTtlMs: integer(env.PROVIDER_CACHE_TTL_MS, 5 * 60_000),
    youtube: {
      invidiousInstances: list(env.INVIDIOUS_INSTANCES, [
        'https://yt.chocolatemoo53.com',
      ]),
      preferredAudioItags: list(env.YOUTUBE_AUDIO_ITAGS, ['140', '139', '251', '250']).map(Number),
    },
    tiktok: {
      endpoints: list(env.TIKTOK_PROVIDER_ENDPOINTS, [
        'https://www.tikwm.com/api/',
      ]),
    },
    twitter: {
      endpoints: list(env.TWITTER_PROVIDER_ENDPOINTS, [
        'https://api.fxtwitter.com',
        'https://api.vxtwitter.com',
      ]),
    },
    reddit: {
      endpoints: list(env.REDDIT_PROVIDER_ENDPOINTS, [
        'https://api.pullpush.io',
        'https://www.reddit.com',
      ]),
    },
    pinterest: {
      enabled: boolean(env.PINTEREST_ENABLED, true),
    },
    instagram: {
      providerUrl: env.INSTAGRAM_PROVIDER_URL || '',
    },
    facebook: {
      providerUrl: env.FACEBOOK_PROVIDER_URL || '',
    },
    threads: {
      enabled: boolean(env.THREADS_ENABLED, true),
    },
    ephoto: {
      timeoutMs: integer(env.EPHOTO_TIMEOUT_MS, 20_000),
    },
  },
  media: {
    ffmpegPath: env.FFMPEG_PATH || require('ffmpeg-static'),
    ffmpegTimeoutMs: integer(env.FFMPEG_TIMEOUT_MS, 75_000),
    cacheDir: env.MEDIA_CACHE_DIR || path.join(require('os').tmpdir(), 'ghost-api-media'),
    cacheTtlMs: integer(env.MEDIA_CACHE_TTL_MS, 30 * 60_000),
    maxOutputBytes: integer(env.MAX_MEDIA_OUTPUT_BYTES, 80 * 1024 * 1024),
    mp3Bitrate: env.MP3_BITRATE || '128k',
  },
  token: {
    secret: tokenSecret,
    ttlMs: integer(env.DOWNLOAD_TOKEN_TTL_MS, 15 * 60_000),
    generatedSecret: !env.DOWNLOAD_TOKEN_SECRET,
  },
  health: {
    enabled: boolean(env.HEALTH_CHECKS_ENABLED, true),
    intervalMs: integer(env.HEALTH_CHECK_INTERVAL_MS, 5 * 60_000),
    timeoutMs: integer(env.HEALTH_CHECK_TIMEOUT_MS, 8_000),
    startupDelayMs: integer(env.HEALTH_CHECK_STARTUP_DELAY_MS, 5_000),
  },
  logging: {
    level: env.LOG_LEVEL || (isProduction ? 'info' : 'debug'),
  },
};
