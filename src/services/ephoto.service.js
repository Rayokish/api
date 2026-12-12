'use strict';

const { EFFECTS, createEphotoRegistry } = require('../providers/ephoto');
const { TtlCache } = require('../utils/cache');
const { badRequest } = require('../utils/errors');

const registries = Object.fromEntries(
  Object.keys(EFFECTS).map((key) => [key, createEphotoRegistry(key)])
);
const cache = new TtlCache({ ttlMs: 10 * 60_000, maxEntries: 200 });

async function generate(effectKey, textValue) {
  const effect = EFFECTS[effectKey];
  if (!effect) throw badRequest(`Unknown effect. Available: ${Object.keys(EFFECTS).join(', ')}`);
  const text = typeof textValue === 'string' ? textValue.trim() : '';
  if (!text) throw badRequest('The text query parameter is required');
  if (text.length > 80) throw badRequest('The text must be 80 characters or fewer');

  const key = `${effectKey}:${text}`;
  return cache.wrap(key, async () => {
    const registry = registries[effectKey];
    const result = await registry.execute({ text });
    return {
      effect: effect.name,
      effect_key: effectKey,
      text,
      image_url: result.data.image_url,
      provider: result.provider,
      fetched_at: new Date().toISOString(),
    };
  });
}

function list() {
  return Object.entries(EFFECTS).map(([key, effect]) => ({
    key,
    name: effect.name,
    endpoint: `/api/ephoto/text-effect/${key}?text=`,
  }));
}

module.exports = { generate, list, registries };
