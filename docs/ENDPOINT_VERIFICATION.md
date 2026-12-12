# Endpoint Verification Report

Updated 2026-12-12. This report separates local implementation checks from live third-party provider probes. A local route returning HTTP 200 alone is not proof that its integration works. This is not a post-deployment verification; the Render service has not been deployed or probed as part of this change.

| Endpoint group | Status | Tested | Provider or implementation | Notes |
|---|---|---|---|---|
| `GET /health`, `/health/ready` | WORKING | Local contract smoke | Process readiness | Does not assert third-party service health |
| `/status`, `/runtime`, `/api/catalog`, `/api/providers` | WORKING | Local module / response smoke | In-process monitoring | Provider status varies and may be UNKNOWN |
| `/api/download/ytmp3` | DEGRADED | Live provider/source probe, route not fully end-to-end yet | Invidious + bundled FFmpeg | One public instance returns audio stream formats; complete transcode route needs smoke with sample media |
| `/api/download/ytmp4` | DEGRADED | Live source probe | Invidious | Muxed streams available at tested instance; public instance uptime varies |
| `/api/download/tiktok` | DEGRADED | Live valid URL shape probe | TikWM | Successful provider response observed; ongoing rate limits remain possible |
| `/api/download/twitter` | DEGRADED | Live provider probe | FxTwitter/VxTwitter | Live structured media response observed |
| `/api/download/reddit` | DEGRADED | Live provider probe | PullPush; Reddit JSON fallback | PullPush responded; fallback may be network-blocked |
| `/api/download/pinterest` | UNTESTED | Not end-to-end | Public page + JSON-LD | Markup changes; media extraction requires a real pin sample |
| `/api/download/instagram` | REQUIRES CREDENTIALS | Live page probe | Optional operator provider / Open Graph | Public pages returned login wall; no login bypass attempted |
| `/api/download/facebook` | DEGRADED | Live page/provider probe | Optional operator provider / public metadata | Public access can be login-gated; no access-control bypass |
| `/api/download/threads` | UNTESTED | Not end-to-end | Open Graph | Often login-walled; no bypass |
| `/api/ephoto/effects`, `/api/ephoto/text-effect/*` | DEGRADED | Route code and upstream page probe | ePhoto360 | Paths/tokens corrected; generation depends on upstream browser flow |
| `/api/media/*` | WORKING (implementation) | Unit test coverage planned | SSRF-safe metadata inspection | Bounded bytes/time; real arbitrary hosts not tested in route smoke |
| `/api/image/*` | WORKING (implementation) | Unit test coverage planned | Sharp + safe URL fetch | Real remote image transformation still requires integration probe |
| `/api/text/*`, `/api/creative/*` | WORKING (implementation) | Unit tests | Local deterministic code/QR | Check tests for individual cases |
| `/api/developer/*` | DEGRADED | Code review and focused tests | DNS/TLS plus safe HTTP client | IP lookup provider and remote host outcomes vary |
| `/docs`, `/docs/openapi.yaml` | WORKING | OpenAPI parse plus local HTTP smoke | Swagger UI | Served 200 on local boot |
| `/` dashboard | WORKING | Local HTTP smoke | `/status` JSON | Served 200; reads live status |

## Local boot smoke (2026-12-12)

`npm run check` (syntax, 39 files) and `npm test` (10/10 node:test cases) pass. A server was started on port 5055 and probed over HTTP:

- `/health`, `/health/ready`, `/status`, `/api/catalog`, `/api/text/count` passed `scripts/smoke.js` (5/5).
- `/`, `/docs/`, `/status`, `/api/catalog` returned HTTP 200.
- `/api/creative/qr` returned a 1.7 KB `image/png`; `/api/text/hash` and `/api/creative/palette` returned correct structured results.
- `/api/media/validate?url=http://127.0.0.1:5055/` returned 403 `FORBIDDEN_HOST`.
- `/api/download/ytmp3?url=notaurl` returned 400 `INVALID_URL`; `/api/download/tiktok` without a URL returned 400 `VALIDATION_ERROR`; an unknown ePhoto360 effect returned 400 with the available effect list.

This confirms routing, validation, error shape, and local services. It does not confirm third-party media downloads, FFmpeg transcoding on real media, or any deployed environment.

## Live probes during initial audit

- Old YouTube provider hostnames did not resolve. A tested Invidious instance exposed audio adaptive formats and muxed video.
- TikWM responded to a valid public TikTok URL shape.
- FxTwitter/VxTwitter provided structured public post data.
- PullPush Reddit API returned post JSON.
- Instagram and Facebook public routes encountered login or Cloudflare restrictions.
- Old ePhoto360 effect paths returned 404; moved paths use a different token and form fields.

## Verification status semantics

`WORKING` means tested successfully in its stated context. `DEGRADED` means partial success, provider variability, or an incomplete end-to-end test. `BROKEN` requires confirmed failure of the current implementation. `UNTESTED` has no verification. `REQUIRES CREDENTIALS` indicates operator configuration is required. Public social content must remain accessible without bypassing platform controls.
