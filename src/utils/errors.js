'use strict';

class AppError extends Error {
  constructor(code, message, status = 500, details) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.status = status;
    this.details = details;
    this.expose = status < 500;
    Error.captureStackTrace?.(this, AppError);
  }
}

const codes = {
  VALIDATION_ERROR: 400,
  INVALID_URL: 400,
  UNSUPPORTED_PLATFORM: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  FORBIDDEN_HOST: 403,
  NOT_FOUND: 404,
  MEDIA_NOT_FOUND: 404,
  METHOD_NOT_ALLOWED: 405,
  PAYLOAD_TOO_LARGE: 413,
  RATE_LIMITED: 429,
  UPSTREAM_PROVIDER_ERROR: 502,
  PROVIDER_UNAVAILABLE: 503,
  UPSTREAM_TIMEOUT: 504,
  INTERNAL_ERROR: 500,
};

function appError(code, message, details) {
  return new AppError(code, message, codes[code] || 500, details);
}

const badRequest = (message, details) => appError('VALIDATION_ERROR', message, details);
const invalidUrl = (message = 'A valid public http(s) URL is required') =>
  appError('INVALID_URL', message);
const forbidden = (message = 'This host is not allowed') => appError('FORBIDDEN_HOST', message);
const notFound = (message = 'Resource not found') => appError('NOT_FOUND', message);
const mediaNotFound = (message = 'No downloadable media was found at that URL') =>
  appError('MEDIA_NOT_FOUND', message);
const unauthorized = (message = 'A valid API key is required') => appError('UNAUTHORIZED', message);
const rateLimited = (message = 'Too many requests') => appError('RATE_LIMITED', message);
const upstream = (message = 'The upstream provider failed', details) =>
  appError('UPSTREAM_PROVIDER_ERROR', message, details);
const unavailable = (message = 'No provider is currently available', details) =>
  appError('PROVIDER_UNAVAILABLE', message, details);
const timeout = (message = 'The upstream provider timed out', details) =>
  appError('UPSTREAM_TIMEOUT', message, details);

function normalizeError(error) {
  if (error instanceof AppError) return error;

  if (error?.code === 'ECONNABORTED' || error?.code === 'ETIMEDOUT') {
    return timeout('The upstream provider timed out');
  }
  if (error?.code === 'ENOTFOUND' || error?.code === 'EAI_AGAIN') {
    return upstream('The upstream provider could not be reached');
  }
  if (error?.response) {
    const status = error.response.status;
    if (status === 429) {
      return new AppError('RATE_LIMITED', 'The upstream provider is rate limiting requests', 429);
    }
    return upstream(`Upstream provider returned HTTP ${status}`, {
      upstreamStatus: status,
    });
  }
  if (error?.type === 'entity.too.large') {
    return appError('PAYLOAD_TOO_LARGE', 'The request body is too large');
  }
  if (error instanceof SyntaxError && error.status === 400) {
    return badRequest('The request body is not valid JSON');
  }
  return new AppError('INTERNAL_ERROR', 'An unexpected internal error occurred', 500);
}

module.exports = {
  AppError,
  codes,
  appError,
  badRequest,
  invalidUrl,
  forbidden,
  notFound,
  mediaNotFound,
  unauthorized,
  rateLimited,
  upstream,
  unavailable,
  timeout,
  normalizeError,
};
