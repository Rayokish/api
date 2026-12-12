'use strict';

const crypto = require('crypto');
const { badRequest } = require('../utils/errors');

function requireText(value, { max = 100_000, field = 'text' } = {}) {
  if (typeof value !== 'string' || !value.length) throw badRequest(`The ${field} parameter is required`);
  if (value.length > max) throw badRequest(`The ${field} parameter is too long (max ${max})`);
  return value;
}

function base64(value, action = 'encode') {
  const text = requireText(value);
  if (action === 'encode') return { action, output: Buffer.from(text, 'utf8').toString('base64') };
  if (action !== 'decode') throw badRequest("action must be 'encode' or 'decode'");
  const compact = text.replace(/\s+/g, '');
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(compact) || compact.length % 4 === 1) {
    throw badRequest('The input is not valid base64');
  }
  const output = Buffer.from(compact, 'base64').toString('utf8');
  return { action, output, bytes: Buffer.byteLength(output, 'utf8') };
}

function urlCodec(value, action = 'encode') {
  const text = requireText(value);
  if (action === 'encode') return { action, output: encodeURIComponent(text) };
  if (action === 'decode') {
    try {
      return { action, output: decodeURIComponent(text) };
    } catch {
      throw badRequest('The input contains invalid percent-encoding');
    }
  }
  throw badRequest("action must be 'encode' or 'decode'");
}

function json(value, action = 'format', spaces = 2) {
  const text = requireText(value, { max: 500_000 });
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    return {
      valid: false,
      action,
      error: error.message,
    };
  }
  if (action === 'validate') return { valid: true, action, type: Array.isArray(parsed) ? 'array' : typeof parsed };
  if (action === 'format') {
    const indent = Math.min(Math.max(Number(spaces) || 2, 0), 8);
    return { valid: true, action, output: JSON.stringify(parsed, null, indent) };
  }
  throw badRequest("action must be 'format' or 'validate'");
}

function words(value) {
  return value
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

function changeCase(value, type = 'lower') {
  const text = requireText(value);
  const parts = words(text);
  switch (type) {
    case 'lower':
      return text.toLowerCase();
    case 'upper':
      return text.toUpperCase();
    case 'title':
      return parts.map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()).join(' ');
    case 'sentence': {
      const lower = text.toLowerCase();
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    }
    case 'camel':
      return parts
        .map((word, index) => {
          const lower = word.toLowerCase();
          return index === 0 ? lower : lower.charAt(0).toUpperCase() + lower.slice(1);
        })
        .join('');
    case 'pascal':
      return parts.map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()).join('');
    case 'snake':
      return parts.map((word) => word.toLowerCase()).join('_');
    case 'kebab':
      return parts.map((word) => word.toLowerCase()).join('-');
    case 'constant':
      return parts.map((word) => word.toUpperCase()).join('_');
    default:
      throw badRequest('Unsupported case type');
  }
}

function count(value) {
  const text = requireText(value);
  const wordMatches = text.match(/\b[\p{L}\p{N}'’-]+\b/gu) || [];
  const sentenceMatches = text.split(/[.!?]+(?:\s|$)/).filter((part) => part.trim()).length;
  const paragraphs = text.split(/\n\s*\n/).filter((part) => part.trim()).length;
  return {
    characters: text.length,
    characters_no_spaces: text.replace(/\s/g, '').length,
    words: wordMatches.length,
    sentences: sentenceMatches,
    paragraphs,
    lines: text.split(/\r?\n/).length,
    unique_words: new Set(wordMatches.map((word) => word.toLowerCase())).size,
    reading_time_minutes: Math.max(1, Math.ceil(wordMatches.length / 220)),
  };
}

function hash(value, algorithm = 'sha256') {
  const text = requireText(value);
  const allowed = ['sha256', 'sha512', 'sha1', 'md5'];
  if (!allowed.includes(algorithm)) throw badRequest(`algorithm must be one of: ${allowed.join(', ')}`);
  return {
    algorithm,
    output: crypto.createHash(algorithm).update(text, 'utf8').digest('hex'),
  };
}

function uuid(countValue = 1) {
  const count = Math.min(Math.max(Number.parseInt(countValue, 10) || 1, 1), 100);
  const values = Array.from({ length: count }, () => crypto.randomUUID());
  return { count, uuids: values, uuid: values[0] };
}

function passwordStrength(password) {
  if (typeof password !== 'string' || !password.length) throw badRequest('The password parameter is required');
  if (password.length > 512) throw badRequest('The password is too long');
  let pool = 0;
  if (/[a-z]/.test(password)) pool += 26;
  if (/[A-Z]/.test(password)) pool += 26;
  if (/\d/.test(password)) pool += 10;
  if (/[^A-Za-z0-9]/.test(password)) pool += 33;
  const entropy = password.length * Math.log2(Math.max(pool, 1));
  let score = 0;
  if (entropy >= 28) score = 1;
  if (entropy >= 40) score = 2;
  if (entropy >= 60) score = 3;
  if (entropy >= 80) score = 4;

  const feedback = [];
  if (password.length < 12) feedback.push('Use at least 12 characters');
  if (!/[A-Z]/.test(password)) feedback.push('Add an uppercase letter');
  if (!/[a-z]/.test(password)) feedback.push('Add a lowercase letter');
  if (!/\d/.test(password)) feedback.push('Add a number');
  if (!/[^A-Za-z0-9]/.test(password)) feedback.push('Add a symbol');
  if (/^(.)\1+$/.test(password)) feedback.push('Avoid repeated characters');
  if (/password|qwerty|letmein|admin/i.test(password)) feedback.push('Avoid common passwords');

  return {
    score,
    label: ['very weak', 'weak', 'fair', 'strong', 'very strong'][score],
    entropy_bits: Math.round(entropy * 10) / 10,
    length: password.length,
    feedback,
  };
}

module.exports = { base64, urlCodec, json, changeCase, count, hash, uuid, passwordStrength };
