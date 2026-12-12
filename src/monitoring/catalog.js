'use strict';

const endpoints = [
  { id: 'ytmp3', name: 'YouTube MP3', method: 'GET', path: '/api/download/ytmp3', category: 'Downloaders', provider: 'youtube', description: 'Resolve a YouTube video and return a signed MP3 download URL.' },
  { id: 'ytmp4', name: 'YouTube MP4', method: 'GET', path: '/api/download/ytmp4', category: 'Downloaders', provider: 'youtube', description: 'Resolve a YouTube video and return a signed MP4 download URL.' },
  { id: 'tiktok', name: 'TikTok', method: 'GET', path: '/api/download/tiktok', category: 'Downloaders', provider: 'tiktok', description: 'Extract HD/SD video, audio and metadata from a public TikTok URL.' },
  { id: 'instagram', name: 'Instagram', method: 'GET', path: '/api/download/instagram', category: 'Downloaders', provider: 'instagram', description: 'Extract public Instagram media when the upstream page exposes it.' },
  { id: 'facebook', name: 'Facebook', method: 'GET', path: '/api/download/facebook', category: 'Downloaders', provider: 'facebook', description: 'Extract public Facebook video via plugin or configured provider.' },
  { id: 'twitter', name: 'X / Twitter', method: 'GET', path: '/api/download/twitter', category: 'Downloaders', provider: 'twitter', description: 'Extract video and image variants from an X/Twitter post.' },
  { id: 'reddit', name: 'Reddit', method: 'GET', path: '/api/download/reddit', category: 'Downloaders', provider: 'reddit', description: 'Extract video, image or gallery media from a Reddit post.' },
  { id: 'pinterest', name: 'Pinterest', method: 'GET', path: '/api/download/pinterest', category: 'Downloaders', provider: 'pinterest', description: 'Extract public pin image or video metadata.' },
  { id: 'threads', name: 'Threads', method: 'GET', path: '/api/download/threads', category: 'Downloaders', provider: 'threads', description: 'Extract public Threads media when Open Graph exposes it.' },

  { id: 'media_validate', name: 'Validate media URL', method: 'GET', path: '/api/media/validate', category: 'Media utilities', provider: null, description: 'Validate URL syntax and reject private or unsafe hosts.' },
  { id: 'media_info', name: 'Media info', method: 'GET', path: '/api/media/info', category: 'Media utilities', provider: null, description: 'Inspect content type, size, extension and range support.' },
  { id: 'media_metadata', name: 'Media metadata', method: 'GET', path: '/api/media/metadata', category: 'Media utilities', provider: null, description: 'Extract image dimensions or FFmpeg audio/video stream metadata.' },
  { id: 'media_thumbnail', name: 'Media thumbnail', method: 'GET', path: '/api/media/thumbnail', category: 'Media utilities', provider: null, description: 'Generate a PNG thumbnail from an image or video.' },

  { id: 'text_base64', name: 'Base64', method: 'GET', path: '/api/text/base64', category: 'Text utilities', provider: null, description: 'Encode or decode base64 text.' },
  { id: 'text_url', name: 'URL encoding', method: 'GET', path: '/api/text/url', category: 'Text utilities', provider: null, description: 'Encode or decode URL components.' },
  { id: 'text_json', name: 'JSON tools', method: 'GET', path: '/api/text/json', category: 'Text utilities', provider: null, description: 'Validate or pretty-print JSON.' },
  { id: 'text_case', name: 'Case converter', method: 'GET', path: '/api/text/case', category: 'Text utilities', provider: null, description: 'Convert text to camel, snake, kebab, title and other cases.' },
  { id: 'text_count', name: 'Text counter', method: 'GET', path: '/api/text/count', category: 'Text utilities', provider: null, description: 'Count words, characters, sentences, paragraphs and reading time.' },
  { id: 'text_hash', name: 'Hash generator', method: 'GET', path: '/api/text/hash', category: 'Text utilities', provider: null, description: 'Generate SHA-256, SHA-512, SHA-1 or MD5 hashes.' },
  { id: 'text_uuid', name: 'UUID generator', method: 'GET', path: '/api/text/uuid', category: 'Text utilities', provider: null, description: 'Generate up to 100 RFC 4122 UUIDs.' },
  { id: 'text_password', name: 'Password strength', method: 'GET', path: '/api/text/password-strength', category: 'Text utilities', provider: null, description: 'Estimate entropy and return actionable password feedback.' },

  { id: 'dev_ip', name: 'IP information', method: 'GET', path: '/api/developer/ip', category: 'Developer tools', provider: null, description: 'Look up public IP geolocation and network metadata.' },
  { id: 'dev_dns', name: 'DNS lookup', method: 'GET', path: '/api/developer/dns', category: 'Developer tools', provider: null, description: 'Resolve A, AAAA, MX, TXT, NS, CNAME, SOA or CAA records.' },
  { id: 'dev_http', name: 'HTTP inspector', method: 'GET', path: '/api/developer/http', category: 'Developer tools', provider: null, description: 'Inspect status, headers, latency and a bounded body preview.' },
  { id: 'dev_url_status', name: 'URL status', method: 'GET', path: '/api/developer/url-status', category: 'Developer tools', provider: null, description: 'Check whether a public URL is reachable.' },
  { id: 'dev_metadata', name: 'Website metadata', method: 'GET', path: '/api/developer/metadata', category: 'Developer tools', provider: null, description: 'Extract title, description, canonical URL, favicon and Open Graph tags.' },
  { id: 'dev_user_agent', name: 'User-agent parser', method: 'GET', path: '/api/developer/user-agent', category: 'Developer tools', provider: null, description: 'Parse browser, operating system, device class and bot signals.' },
  { id: 'dev_ssl', name: 'SSL certificate', method: 'GET', path: '/api/developer/ssl', category: 'Developer tools', provider: null, description: 'Inspect a public host certificate, issuer and expiry.' },
  { id: 'dev_server', name: 'Server information', method: 'GET', path: '/api/developer/server', category: 'Developer tools', provider: null, description: 'Return runtime, platform, memory and uptime information.' },

  { id: 'image_info', name: 'Image info', method: 'GET', path: '/api/image/info', category: 'Image APIs', provider: null, description: 'Inspect image format, dimensions, channels and alpha.' },
  { id: 'image_compress', name: 'Image compression', method: 'GET', path: '/api/image/compress', category: 'Image APIs', provider: null, description: 'Compress a remote image to JPEG, PNG, WebP or AVIF.' },
  { id: 'image_convert', name: 'Image conversion', method: 'GET', path: '/api/image/convert', category: 'Image APIs', provider: null, description: 'Convert a remote image to another supported format.' },
  { id: 'image_resize', name: 'Image resize', method: 'GET', path: '/api/image/resize', category: 'Image APIs', provider: null, description: 'Resize with cover, contain, inside, outside or fill fit modes.' },
  { id: 'image_thumbnail', name: 'Image thumbnail', method: 'GET', path: '/api/image/thumbnail', category: 'Image APIs', provider: null, description: 'Generate a square PNG thumbnail.' },

  { id: 'creative_qr', name: 'QR code', method: 'GET', path: '/api/creative/qr', category: 'Creative APIs', provider: null, description: 'Generate a PNG or SVG QR code.' },
  { id: 'creative_palette', name: 'Color palette', method: 'GET', path: '/api/creative/palette', category: 'Creative APIs', provider: null, description: 'Generate a deterministic palette from a hex color.' },
  { id: 'creative_color', name: 'Color information', method: 'GET', path: '/api/creative/color', category: 'Creative APIs', provider: null, description: 'Convert hex to RGB/HSL and calculate contrast.' },
  { id: 'creative_gradient', name: 'Gradient text', method: 'GET', path: '/api/creative/gradient-text', category: 'Creative APIs', provider: null, description: 'Render gradient text as an SVG.' },
  { id: 'creative_stylish', name: 'Stylish text', method: 'GET', path: '/api/creative/stylish-text', category: 'Creative APIs', provider: null, description: 'Transform text into Unicode styles.' },
  { id: 'creative_emoji', name: 'Emoji search', method: 'GET', path: '/api/creative/emoji', category: 'Creative APIs', provider: null, description: 'Search a curated emoji set by category.' },

  { id: 'ephoto_deadpool', name: 'Deadpool effect', method: 'GET', path: '/api/ephoto/text-effect/deadpool', category: 'Text effects', provider: 'ephoto:deadpool', description: 'Generate a Deadpool-style text effect.' },
  { id: 'ephoto_comic', name: '3D Comic effect', method: 'GET', path: '/api/ephoto/text-effect/comic-3d', category: 'Text effects', provider: 'ephoto:comic-3d', description: 'Generate a 3D comic-style text effect.' },
  { id: 'ephoto_dragon', name: 'Dragon Ball effect', method: 'GET', path: '/api/ephoto/text-effect/dragon-ball', category: 'Text effects', provider: 'ephoto:dragon-ball', description: 'Generate a Dragon Ball-style text effect.' },
  { id: 'ephoto_silver', name: 'Silver 3D effect', method: 'GET', path: '/api/ephoto/text-effect/silver-3d', category: 'Text effects', provider: 'ephoto:silver-3d', description: 'Generate a glossy silver 3D text effect.' },
  { id: 'ephoto_neon', name: 'Colorful Neon effect', method: 'GET', path: '/api/ephoto/text-effect/colorful-neon', category: 'Text effects', provider: 'ephoto:colorful-neon', description: 'Generate a colorful neon text effect.' },
];

const categories = [...new Set(endpoints.map((endpoint) => endpoint.category))];

module.exports = { endpoints, categories };
