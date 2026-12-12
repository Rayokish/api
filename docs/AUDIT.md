# GHOST API — Repository Audit

Date: 2026-12-12
Repository: `https://github.com/Rayokish/api`
Baseline commit: `8dbb3c4` (`main`)

## 1. Baseline inventory

The repository is a small CommonJS Express application:

- `index.js` — application entry point, CORS, static files, error handler, `app.listen`.
- `config.js` — port and creator only.
- `routes/downloader.js` — YouTube MP3/MP4, TikTok, Instagram, Facebook, Twitter.
- `routes/ephoto.js` — five ePhoto360 text effects plus an effects list.
- `routes/status.js` — runtime/status/health, backed by a JSON file in the source tree.
- `middleware/statusMonitor.js` — in-process endpoint checker.
- `scrapers/download/*` — axios/cheerio adapters.
- `scrapers/ephoto/*` — five near-duplicate ePhoto360 adapters.
- `public/` — landing page, downloader UI, ePhoto UI, 404 page.
- Deployment files: `Dockerfile`, `Procfile`, `render.yaml`, `heroku.yml`, `vercel.json`.

## 2. Confirmed defects

### Response contract

Every downloader route returns HTTP 200 and `success: true` even when the scraper returns
`{success:false, error:...}`. This is the root cause of false-positive monitoring and misleading
client behavior. Errors are strings, not structured objects, and the HTTP status does not reflect
the failure class.

### Provider failures observed during the audit

| Provider | Observation | Consequence |
|---|---|---|
| `yts.giftedtech.web.id` | DNS resolution failed (`Could not resolve host`) | YouTube metadata step cannot run |
| `d.ymcdn.org` | DNS resolution failed | YouTube MP3/MP4 conversion cannot run |
| `indown.io` | HTTP 403 Cloudflare challenge | Instagram downloads fail |
| `fbdown.net` | DNS resolution failed; homepage also blocked | Facebook downloads fail |
| `twitsave.com` | Redirects to `/en`; page structure changed | Twitter extraction is unreliable |
| `en.ephoto360.com` old paths | HTTP 404 | All five ePhoto effects fail |
| TikWM | API reachable; valid TikTok URLs return `code: 0` | TikTok is viable |
| FxTwitter | HTTP 200 with structured media variants | X/Twitter is viable |
| PullPush Reddit archive | HTTP 200 with submission JSON | Reddit is viable |
| Invidious (`yt.chocolatemoo53.com`) | HTTP 200, 5 audio-only formats, muxed video streams | YouTube is viable with a live adapter |

The ePhoto pages moved to new numeric paths and now use a `token` field (not `_token`) and
`text[]` inputs. The old adapters posted the wrong fields to dead URLs.

### Monitoring

- AI Chat, AI Image, and AI TTS are monitored even though no such routes exist.
- Nested scraper failures are counted as success.
- A 5-second timeout is shorter than a real conversion.
- Health checks perform real downloads every five minutes.
- Overall status is only `active`, `degraded`, or `down`; there is no distinction between server,
  endpoint, and provider health.

### Security and operations

- Wildcard dependency versions (`axios: "*"`, `express: "*"`, etc.).
- `fs`, `path`, `os`, `querystring` declared as npm dependencies.
- A broken local dependency (`gifted-api: "file:"`).
- `pm2` used as the production start command inside Render (process nesting).
- CORS allowlist is hardcoded and does not include the production host.
- No Helmet, rate limiting, request limits, input validation, or SSRF protection.
- Internal stack traces and raw upstream messages are exposed.
- Runtime statistics are written into the source tree every second, which is unsuitable for
  ephemeral or read-only deployments.
- No tests, no OpenAPI specification, no Swagger UI, and an empty README.
- `render.yaml` points at a different repository (`mauricegift/gifted-api`).

## 3. Replacement architecture

```
src/
  app.js, server.js
  config/
  routes/        download, ephoto, utility, developer, image, creative, status, docs
  controllers/   thin HTTP adapters
  services/      normalization, transcoding, utilities
  providers/     registry + platform adapters
  middleware/    security, validation, logging, errors
  monitoring/    provider and endpoint health
  utils/         errors, SSRF, tokens, cache, logger
test/
docs/
public/dashboard/
```

Key decisions:

1. **One response contract.** Success returns `{success,status,creator,result}`; failure returns
   `{success:false,status,creator,error:{code,message,details?}}`.
2. **Provider registry.** Ordered providers, bounded retries, circuit breakers with cooldown and
   recovery, response normalization, latency/failure statistics.
3. **Truthful health.** Server, endpoint, and provider health are separate. Health checks are
   lightweight metadata probes, never full downloads. States: ONLINE, DEGRADED, OFFLINE, UNKNOWN,
   CHECKING.
4. **Real YouTube MP3.** Invidious supplies audio-only streams; FFmpeg transcodes to MP3 and caches
   the result. No dead conversion service and no mislabeled M4A.
5. **SSRF controls.** Public URL validation, DNS-pinned agents, redirect revalidation, allowed
   ports, size limits, and no private network access.
6. **Security.** Helmet, tiered rate limits, CORS allowlist, body limits, request IDs, structured
   logs, safe production errors, optional API key.
7. **No PM2 in production.** `node src/server.js`, graceful shutdown, `PORT` binding.
8. **Tests and docs.** `node:test` suites, smoke script, OpenAPI 3.1, Swagger UI, README, API
   documentation, changelog, contribution guide, environment template.

## 4. Honest provider status at implementation time

| Platform | Implementation | Status | Notes |
|---|---|---|---|
| YouTube MP4 | Invidious multi-instance | DEGRADED | Works when the configured instance returns muxed video; public instances vary |
| YouTube MP3 | Invidious + FFmpeg | DEGRADED | Genuine transcoding; requires a live Invidious instance and CPU time |
| TikTok | TikWM | WORKING (validated URL shape) | Provider can still rate-limit |
| X/Twitter | FxTwitter + VxTwitter | WORKING | FxTwitter verified with a live post |
| Reddit | PullPush + Reddit JSON | WORKING (PullPush verified) | Reddit direct JSON is blocked from some datacenter IPs |
| Pinterest | Public pin page + JSON-LD | UNTESTED | Pin markup varies; no fabricated URLs |
| Instagram | Optional configured provider + Open Graph | REQUIRES CREDENTIALS | Public pages are login-walled |
| Facebook | Optional configured provider + plugin + Open Graph | DEGRADED | Plugin media URLs are not consistently exposed |
| Threads | Open Graph | UNTESTED | Public pages are often login-walled |
| ePhoto360 | Corrected paths/tokens | DEGRADED | Generation endpoint may not return an image without browser-side flow |

No endpoint is marked WORKING unless it was exercised against a real response during this task.
