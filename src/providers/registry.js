'use strict';

const config = require('../config');
const logger = require('../utils/logger');
const { AppError, appError, unavailable, timeout, upstream } = require('../utils/errors');

class ProviderError extends Error {
  constructor(code, message, { retryable = false, status = 502, details } = {}) {
    super(message);
    this.name = 'ProviderError';
    this.code = code;
    this.retryable = retryable;
    this.status = status;
    this.details = details;
  }
}

function withTimeout(promise, ms, label = 'provider') {
  let timer;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => reject(timeout(`${label} did not respond in time`)), ms);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => clearTimeout(timer));
}

function normalizeProviderError(error, providerName) {
  if (error instanceof ProviderError) {
    return new AppError(error.code, error.message, error.status, {
      provider: providerName,
      ...(error.details || {}),
    });
  }
  if (error instanceof AppError) {
    return new AppError(error.code, error.message, error.status, {
      ...(error.details || {}),
      provider: providerName,
    });
  }
  if (error?.code === 'ECONNABORTED' || error?.code === 'ETIMEDOUT') {
    return new AppError('UPSTREAM_TIMEOUT', `${providerName} timed out`, 504, {
      provider: providerName,
    });
  }
  if (error?.response) {
    const status = error.response.status;
    const retryable = status === 429 || status >= 500;
    return new AppError(
      retryable ? 'UPSTREAM_PROVIDER_ERROR' : 'UPSTREAM_REQUEST_REJECTED',
      `${providerName} returned HTTP ${status}`,
      retryable ? 502 : 422,
      { provider: providerName, upstreamStatus: status, retryable }
    );
  }
  return new AppError('UPSTREAM_PROVIDER_ERROR', `${providerName} failed`, 502, {
    provider: providerName,
    retryable: true,
  });
}

function isRetryable(error) {
  if (error instanceof ProviderError) return error.retryable;
  if (error instanceof AppError) return Boolean(error.details?.retryable);
  return ['ECONNRESET', 'ECONNREFUSED', 'ETIMEDOUT', 'EAI_AGAIN'].includes(error?.code);
}

class ProviderRegistry {
  constructor(platform, providers = [], options = {}) {
    this.platform = platform;
    this.providers = providers
      .filter(Boolean)
      .map((provider, index) => ({
        priority: 100 + index,
        timeoutMs: config.providers.timeoutMs,
        ...provider,
        stats: {
          total: 0,
          success: 0,
          failure: 0,
          consecutiveFailures: 0,
          avgLatencyMs: 0,
          lastLatencyMs: null,
          lastSuccessAt: null,
          lastFailureAt: null,
          lastError: null,
        },
        circuit: {
          state: 'closed',
          failures: 0,
          openUntil: 0,
          cooldownMs: config.providers.cooldownMs,
        },
        health: {
          status: 'unknown',
          lastCheck: null,
          lastError: null,
          latencyMs: null,
        },
      }))
      .sort((a, b) => a.priority - b.priority);

    this.options = {
      retries: config.providers.retries,
      failureThreshold: config.providers.failureThreshold,
      cooldownMs: config.providers.cooldownMs,
      maxCooldownMs: config.providers.maxCooldownMs,
      timeoutMs: config.providers.timeoutMs,
      ...options,
    };
  }

  get size() {
    return this.providers.length;
  }

  _available(provider) {
    const now = Date.now();
    if (provider.circuit.state === 'open' && now < provider.circuit.openUntil) {
      return false;
    }
    if (provider.circuit.state === 'open' && now >= provider.circuit.openUntil) {
      provider.circuit.state = 'half-open';
    }
    return true;
  }

  _recordSuccess(provider, latencyMs) {
    const stats = provider.stats;
    stats.total += 1;
    stats.success += 1;
    stats.consecutiveFailures = 0;
    stats.lastLatencyMs = latencyMs;
    stats.avgLatencyMs = Math.round(
      (stats.avgLatencyMs * (stats.success - 1) + latencyMs) / stats.success
    );
    stats.lastSuccessAt = new Date().toISOString();
    stats.lastError = null;
    provider.circuit.state = 'closed';
    provider.circuit.failures = 0;
    provider.circuit.cooldownMs = this.options.cooldownMs;
    provider.circuit.openUntil = 0;
    provider.health.status = 'online';
  }

  _recordFailure(provider, error) {
    const stats = provider.stats;
    stats.total += 1;
    stats.failure += 1;
    stats.consecutiveFailures += 1;
    stats.lastFailureAt = new Date().toISOString();
    stats.lastError = error.message;
    provider.circuit.failures += 1;

    if (provider.circuit.failures >= this.options.failureThreshold) {
      provider.circuit.state = 'open';
      provider.circuit.openUntil = Date.now() + provider.circuit.cooldownMs;
      provider.circuit.cooldownMs = Math.min(
        provider.circuit.cooldownMs * 2,
        this.options.maxCooldownMs
      );
      logger.warn('Provider circuit opened', {
        platform: this.platform,
        provider: provider.name,
        failures: provider.circuit.failures,
        retryInMs: provider.circuit.cooldownMs,
      });
    }
  }

  async execute(input, context = {}) {
    const attempts = [];
    let lastError = null;

    for (const provider of this.providers) {
      if (!this._available(provider)) {
        attempts.push({
          provider: provider.name,
          skipped: true,
          reason: 'circuit_open',
          retryAt: new Date(provider.circuit.openUntil).toISOString(),
        });
        continue;
      }

      for (let attempt = 0; attempt <= this.options.retries; attempt += 1) {
        const started = Date.now();
        try {
          const data = await withTimeout(
            Promise.resolve().then(() => provider.execute(input, context)),
            provider.timeoutMs || this.options.timeoutMs,
            `${this.platform}/${provider.name}`
          );
          if (!data) {
            throw new ProviderError('EMPTY_PROVIDER_RESPONSE', 'Provider returned an empty response');
          }
          this._recordSuccess(provider, Date.now() - started);
          return { data, provider: provider.name, attempts, latencyMs: Date.now() - started };
        } catch (error) {
          const normalized = normalizeProviderError(error, provider.name);
          lastError = normalized;
          this._recordFailure(provider, normalized);
          attempts.push({
            provider: provider.name,
            attempt: attempt + 1,
            code: normalized.code,
            message: normalized.message,
            latencyMs: Date.now() - started,
          });
          const retryable = isRetryable(error) || normalized.code === 'UPSTREAM_TIMEOUT';
          if (!retryable || attempt >= this.options.retries) break;
          await new Promise((resolve) => setTimeout(resolve, 250 * (attempt + 1)));
        }
      }
    }

    throw unavailable(
      `No ${this.platform} provider could complete the request`,
      { platform: this.platform, attempts, lastError: lastError?.message }
    );
  }

  async checkHealth() {
    await Promise.all(
      this.providers.map(async (provider) => {
        if (typeof provider.healthCheck !== 'function') {
          provider.health.status = 'unknown';
          return;
        }
        const started = Date.now();
        try {
          const result = await withTimeout(
            Promise.resolve().then(() => provider.healthCheck()),
            config.health.timeoutMs,
            `${this.platform}/${provider.name} health`
          );
          provider.health.status = result === false ? 'offline' : 'online';
          provider.health.lastError = result === false ? 'Health check returned false' : null;
        } catch (error) {
          provider.health.status = 'offline';
          provider.health.lastError = error.message;
        }
        provider.health.lastCheck = new Date().toISOString();
        provider.health.latencyMs = Date.now() - started;
      })
    );
  }

  getHealth() {
    const providers = this.providers.map((provider) => ({
      name: provider.name,
      priority: provider.priority,
      health: provider.health.status,
      circuit: provider.circuit.state,
      retryAt:
        provider.circuit.state === 'open'
          ? new Date(provider.circuit.openUntil).toISOString()
          : null,
      lastCheck: provider.health.lastCheck,
      lastError: provider.health.lastError,
      latencyMs: provider.health.latencyMs,
      stats: { ...provider.stats },
    }));

    let status = 'unknown';
    if (providers.length) {
      const online = providers.filter((provider) => provider.health === 'online').length;
      const offline = providers.filter((provider) => provider.health === 'offline').length;
      if (online === providers.length) status = 'online';
      else if (online > 0) status = 'degraded';
      else if (offline === providers.length) status = 'offline';
    }

    return {
      platform: this.platform,
      status,
      providers,
    };
  }
}

module.exports = { ProviderRegistry, ProviderError, withTimeout };
