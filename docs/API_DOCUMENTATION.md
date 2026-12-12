# GHOST API — API Documentation

Base URL: `https://api.kishtech.co.ke` (configured target; availability is not implied by this document). Local default: `http://localhost:3000`.

Interactive schema: `/docs`. Machine-readable OpenAPI: `/docs/openapi.yaml`. JSON endpoint index: `/api/catalog`.

## Authentication and request limits

Authentication is optional unless the operator configures `API_KEY`. When enabled, send `X-API-Key: <key>`. Do not put a secret in a public URL. Defaults are 120 requests per minute per IP, 30 downloader requests per minute, and 20 image requests per minute. Operators can configure these limits through environment variables.

Downloader requests accept a `url` query parameter (the legacy `link` alias is also accepted). Only public HTTP(S) URLs are accepted for URL-inspection/transformation routes. Private IPs, loopback, link-local and disallowed ports are rejected. Platform adapters require a URL matching that platform.

## Response contract

JSON success:

```json
{"success":true,"status":200,"creator":"Ghost","result":{"...":"..."}}
```

JSON error:

```json
{"success":false,"status":503,"creator":"Ghost","error":{"code":"PROVIDER_UNAVAILABLE","message":"No provider is currently available","request_id":"..."}}
```

Binary operations return bytes with the appropriate `Content-Type`, not a JSON envelope. Password strength is a heuristic only; it does not query breach databases.

## Status and monitoring

| Method | Path | Description |
|---|---|---|
| GET | `/health` | Liveness only; confirms the process responds |
| GET | `/health/ready` | Readiness probe |
| GET | `/status` | Server, endpoint, and provider health and request counts |
| GET | `/runtime` | Uptime and memory statistics |
| GET | `/api/catalog` | Endpoint descriptions and current statuses |
| GET | `/api/providers` | Provider circuit, stats, and latest health check |
| GET | `/api/providers/{platform}` | One provider group |

Provider checks use provider-declared lightweight probes. They do not download media. `UNKNOWN` means no meaningful probe exists; an `ONLINE` server does not mean every upstream integration works.

## Downloader APIs

| Method | Path | Query | Notes |
|---|---|---|---|
| GET | `/api/download/ytmp3` | `url` | Invidious stream + FFmpeg MP3; resource-intensive and cached temporarily |
| GET | `/api/download/ytmp4` | `url` | YouTube resolution from configured Invidious instances |
| GET | `/api/download/tiktok` | `url` | TikWM adapter; provider rate limits may apply |
| GET | `/api/download/twitter` | `url` | FxTwitter/VxTwitter public post adapters |
| GET | `/api/download/reddit` | `url` | PullPush/Reddit JSON public post adapters |
| GET | `/api/download/pinterest` | `url` | Public page parsing; markup may vary |
| GET | `/api/download/instagram` | `url` | Public accessible media; login walls are not bypassed |
| GET | `/api/download/facebook` | `url` | Public accessible media; login walls are not bypassed |
| GET | `/api/download/threads` | `url` | Public accessible metadata only |

Example: `GET /api/download/twitter?url=https%3A%2F%2Fx.com%2F...`. Only provider-returned media links are emitted. Provider failure yields a non-2xx structured error.

YouTube MP3 and MP4 source routes preserve compatibility. Signed stream routes `/api/download/stream/audio/{token}` and `/api/download/stream/video/{token}` are implementation details; tokens expire and are signed with `DOWNLOAD_TOKEN_SECRET`.

## Media and image utilities

| Path | Parameters | Result |
|---|---|---|
| `/api/media/validate` | `url` | Public URL acceptance result |
| `/api/media/info` | `url` | HTTP status, MIME, byte size, ranges |
| `/api/media/metadata` | `url` | Image metadata or bounded FFmpeg probe (max 25 MB audio/video) |
| `/api/media/thumbnail` | `url`, optional `size` | PNG bytes for public image/video |
| `/api/image/info` | `url` | Format, dimensions, channels and alpha |
| `/api/image/compress` | `url`, `format`, `quality` | JPEG/PNG/WebP/AVIF bytes |
| `/api/image/convert` | `url`, `format` | Converted image bytes |
| `/api/image/resize` | `url`, `width`, `height`, `fit` | Resized image bytes |
| `/api/image/thumbnail` | `url`, optional `size` | Square PNG bytes |

Image inputs are size-limited and decoded using Sharp's pixel limit. Output format choices and width/height caps are validated.

## Text utilities

- `/api/text/base64?text=...&action=encode|decode`
- `/api/text/url?text=...&action=encode|decode`
- `/api/text/json?text=...&action=format|validate&spaces=2`
- `/api/text/case?text=...&type=lower|upper|title|sentence|camel|pascal|snake|kebab|constant`
- `/api/text/count?text=...`
- `/api/text/hash?text=...&algorithm=sha256|sha512|sha1|md5`
- `/api/text/uuid?count=1` (up to 100)
- `/api/text/password-strength?password=...`

Sensitive passwords should not be sent to a remote service. Use the strength endpoint only with suitable privacy controls.

## Creative APIs

- `/api/creative/qr?text=...&format=png|svg`
- `/api/creative/palette?color=%23559AAB&count=5`
- `/api/creative/color?color=%23559AAB`
- `/api/creative/gradient-text?text=...&from=%23559AAB&to=%23F59E0B`
- `/api/creative/stylish-text?text=...&style=bold`
- `/api/creative/emoji?q=...`
- `/api/ephoto/effects` and `/api/ephoto/text-effect/{effect}?text=...`

ePhoto generation depends on an external page/API and can fail when its flow changes.

## Developer APIs

- `/api/developer/ip?ip=...` (lookup provider availability may vary)
- `/api/developer/dns?domain=...&type=A`
- `/api/developer/http?url=...&method=GET|HEAD`
- `/api/developer/url-status?url=...`
- `/api/developer/metadata?url=...`
- `/api/developer/user-agent?ua=...`
- `/api/developer/ssl?host=...`
- `/api/developer/server`
- `/api/developer/test?url=...`

URL inspection is SSRF restricted and bounded. It is not a port scanner, internal network proxy, or arbitrary request relay.

## Errors and troubleshooting

| HTTP | Code | Meaning |
|---:|---|---|
| 400 | `VALIDATION_ERROR`, `INVALID_URL` | Input invalid or URL rejected |
| 401 | `UNAUTHORIZED` | API key absent/invalid when enabled |
| 403 | `FORBIDDEN_HOST` | Private/disallowed network target |
| 404 | `NOT_FOUND`, `MEDIA_NOT_FOUND` | Route or media not found |
| 413 | `PAYLOAD_TOO_LARGE` | Body or remote media exceeds bounds |
| 429 | `RATE_LIMITED` | Caller or upstream limit exceeded |
| 502 | `UPSTREAM_PROVIDER_ERROR` | Provider failed |
| 503 | `PROVIDER_UNAVAILABLE` | No configured provider completed the request |
| 504 | `UPSTREAM_TIMEOUT` | Provider timed out |
| 500 | `INTERNAL_ERROR` | Unexpected server failure; check request ID in logs |

An upstream `403`, login wall, provider challenge, or missing media should be treated as a limitation—not worked around. Check `/api/providers` and retry later if the circuit is open. Do not repeatedly poll a provider.
