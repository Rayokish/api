'use strict';

const QRCode = require('qrcode');
const { badRequest } = require('../utils/errors');

function escapeXml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function hexToRgb(hex) {
  const value = String(hex || '').replace('#', '').trim();
  if (!/^[0-9a-f]{3}$|^[0-9a-f]{6}$/i.test(value)) throw badRequest('Provide a valid hex color');
  const full = value.length === 3 ? value.split('').map((char) => char + char).join('') : value;
  return {
    r: parseInt(full.slice(0, 2), 16),
    g: parseInt(full.slice(2, 4), 16),
    b: parseInt(full.slice(4, 6), 16),
  };
}

function rgbToHex({ r, g, b }) {
  return `#${[r, g, b].map((value) => Math.round(Math.max(0, Math.min(255, value))).toString(16).padStart(2, '0')).join('')}`;
}

function rgbToHsl({ r, g, b }) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    h /= 6;
  }
  return { h: Math.round(h * 360), s: Math.round(s * 100), l: Math.round(l * 100) };
}

function hslToRgb(h, s, l) {
  const hue = ((h % 360) + 360) % 360 / 360;
  const sat = Math.max(0, Math.min(1, s / 100));
  const light = Math.max(0, Math.min(1, l / 100));
  if (sat === 0) {
    const value = Math.round(light * 255);
    return { r: value, g: value, b: value };
  }
  const q = light < 0.5 ? light * (1 + sat) : light + sat - light * sat;
  const p = 2 * light - q;
  const channel = (t) => {
    let temp = t;
    if (temp < 0) temp += 1;
    if (temp > 1) temp -= 1;
    if (temp < 1 / 6) return p + (q - p) * 6 * temp;
    if (temp < 1 / 2) return q;
    if (temp < 2 / 3) return p + (q - p) * (2 / 3 - temp) * 6;
    return p;
  };
  return {
    r: Math.round(channel(hue + 1 / 3) * 255),
    g: Math.round(channel(hue) * 255),
    b: Math.round(channel(hue - 1 / 3) * 255),
  };
}

function luminance({ r, g, b }) {
  const channel = (value) => {
    const normalized = value / 255;
    return normalized <= 0.03928 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrast(a, b) {
  const l1 = luminance(a);
  const l2 = luminance(b);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return Math.round(((lighter + 0.05) / (darker + 0.05)) * 100) / 100;
}

async function qr(text, { size = 320, format = 'png', dark = '#0A1121', light = '#FFFFFF' } = {}) {
  if (typeof text !== 'string' || !text.trim()) throw badRequest('The text parameter is required');
  if (text.length > 1500) throw badRequest('The text is too long for a QR code');
  const width = Math.min(Math.max(Number(size) || 320, 64), 1024);
  const options = {
    width,
    margin: 2,
    errorCorrectionLevel: 'M',
    color: { dark, light },
  };
  if (format === 'svg') {
    const svg = await QRCode.toString(text, { ...options, type: 'svg' });
    return { buffer: Buffer.from(svg), contentType: 'image/svg+xml', extension: 'svg' };
  }
  if (format !== 'png') throw badRequest("format must be 'png' or 'svg'");
  const buffer = await QRCode.toBuffer(text, { ...options, type: 'png' });
  return { buffer, contentType: 'image/png', extension: 'png' };
}

function palette(color = '#559AAB', countValue = 5) {
  const base = hexToRgb(color);
  const hsl = rgbToHsl(base);
  const count = Math.min(Math.max(Number.parseInt(countValue, 10) || 5, 3), 12);
  const colors = [];
  for (let index = 0; index < count; index += 1) {
    const ratio = count === 1 ? 0 : index / (count - 1);
    const hue = hsl.h + (ratio - 0.5) * 40;
    const light = 18 + ratio * 64;
    const saturation = Math.max(28, Math.min(88, hsl.s));
    const rgb = hslToRgb(hue, saturation, light);
    colors.push({
      hex: rgbToHex(rgb),
      rgb,
      hsl: rgbToHsl(rgb),
      contrast_on_white: contrast(rgb, { r: 255, g: 255, b: 255 }),
      contrast_on_black: contrast(rgb, { r: 0, g: 0, b: 0 }),
    });
  }
  return {
    base: { hex: rgbToHex(base), rgb: base, hsl },
    count,
    colors,
  };
}

function colorInfo(color) {
  const rgb = hexToRgb(color);
  return {
    hex: rgbToHex(rgb),
    rgb,
    hsl: rgbToHsl(rgb),
    luminance: Math.round(luminance(rgb) * 1000) / 1000,
    contrast_on_white: contrast(rgb, { r: 255, g: 255, b: 255 }),
    contrast_on_black: contrast(rgb, { r: 0, g: 0, b: 0 }),
  };
}

function gradientText(text, { from = '#559AAB', to = '#F59E0B', size = 96 } = {}) {
  if (typeof text !== 'string' || !text.trim()) throw badRequest('The text parameter is required');
  if (text.length > 80) throw badRequest('The text is too long');
  hexToRgb(from);
  hexToRgb(to);
  const fontSize = Math.min(Math.max(Number(size) || 96, 24), 240);
  const width = Math.min(1600, Math.max(320, Math.round(text.length * fontSize * 0.62)));
  const height = Math.round(fontSize * 1.8);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0%" stop-color="${escapeXml(from)}"/><stop offset="100%" stop-color="${escapeXml(to)}"/>
  </linearGradient></defs>
  <rect width="100%" height="100%" fill="none"/>
  <text x="50%" y="50%" dominant-baseline="middle" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-weight="800" font-size="${fontSize}" fill="url(#g)">${escapeXml(text)}</text>
</svg>`;
  return { svg, contentType: 'image/svg+xml' };
}

const STYLISH = {
  bold: (text) => text.replace(/[A-Za-z0-9]/g, (char) => {
    const code = char.charCodeAt(0);
    if (code >= 65 && code <= 90) return String.fromCodePoint(0x1d400 + code - 65);
    if (code >= 97 && code <= 122) return String.fromCodePoint(0x1d41a + code - 97);
    if (code >= 48 && code <= 57) return String.fromCodePoint(0x1d7ce + code - 48);
    return char;
  }),
  italic: (text) => text.replace(/[A-Za-z]/g, (char) => {
    const code = char.charCodeAt(0);
    return code >= 65 && code <= 90
      ? String.fromCodePoint(0x1d434 + code - 65)
      : String.fromCodePoint(0x1d44e + code - 97);
  }),
  script: (text) => text.replace(/[A-Za-z]/g, (char) => {
    const code = char.charCodeAt(0);
    return code >= 65 && code <= 90
      ? String.fromCodePoint(0x1d49c + code - 65)
      : String.fromCodePoint(0x1d4b6 + code - 97);
  }),
  monospace: (text) => text.replace(/[A-Za-z0-9]/g, (char) => {
    const code = char.charCodeAt(0);
    if (code >= 65 && code <= 90) return String.fromCodePoint(0x1d670 + code - 65);
    if (code >= 97 && code <= 122) return String.fromCodePoint(0x1d68a + code - 97);
    return String.fromCodePoint(0x1d7f6 + code - 48);
  }),
  fullwidth: (text) => text.replace(/[!-~]/g, (char) => String.fromCharCode(char.charCodeAt(0) + 0xfee0)),
  circled: (text) => text.replace(/[A-Za-z]/g, (char) => {
    const code = char.toUpperCase().charCodeAt(0);
    return String.fromCodePoint(0x24b6 + code - 65);
  }),
};

function stylish(text, style = 'bold') {
  if (typeof text !== 'string' || !text.trim()) throw badRequest('The text parameter is required');
  if (text.length > 200) throw badRequest('The text is too long');
  const transform = STYLISH[style];
  if (!transform) throw badRequest(`style must be one of: ${Object.keys(STYLISH).join(', ')}`);
  return { style, input: text, output: transform(text), available_styles: Object.keys(STYLISH) };
}

const EMOJI = {
  smile: ['😄', '😊', '😁', '🙂'],
  love: ['❤️', '💙', '💚', '💛', '💜'],
  fire: ['🔥', '✨', '💥'],
  code: ['💻', '⌨️', '🖥️', '🐛', '🚀'],
  nature: ['🌿', '🌱', '🌳', '🌊', '🌞'],
  food: ['🍕', '🍔', '🍜', '🍣', '🍰'],
  celebration: ['🎉', '🎊', '🥳', '🎈'],
  warning: ['⚠️', '🚨', '⛔'],
  check: ['✅', '☑️', '👍'],
};

function emoji(query) {
  const term = String(query || '').trim().toLowerCase();
  if (!term) {
    return { query: null, categories: Object.keys(EMOJI), emojis: Object.values(EMOJI).flat() };
  }
  const matches = Object.entries(EMOJI)
    .filter(([key]) => key.includes(term))
    .flatMap(([, values]) => values);
  return { query: term, emojis: matches.length ? matches : Object.values(EMOJI).flat().slice(0, 12) };
}

module.exports = { qr, palette, colorInfo, gradientText, stylish, emoji, hexToRgb, rgbToHex, rgbToHsl, contrast };
