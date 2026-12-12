# Security Audit

Review date: 2026-12-12. Scope: repository implementation and local code review, not an external penetration test.

## Controls implemented

| Area | Control |
|---|---|
| HTTP headers | Helmet defaults, `X-Powered-By` disabled |
| CORS | Explicit origin allowlist by default; wildcard only when configured as `*` |
| Request abuse | Per-IP general, downloader, and image rate limits; bounded request bodies |
| Secrets | Environment configuration; optional timing-safe API-key comparison; HMAC signed download tokens |
| Remote URL access | HTTP(S)-only, blocked private/loopback/link-local addresses, DNS pinning, redirect revalidation, allowed-port and body limits |
| Media parsers | Sharp pixel limit, FFmpeg timeout, remote byte bounds, temporary files in OS temp directory |
| Errors/logging | Structured logs with request ID; production responses avoid stacks; no arbitrary upstream body echo |
| Lifecycle | Direct Node process, graceful signal handling, no PM2 nesting |

## Residual risks / follow-up

1. Operators must set a persistent high-entropy `DOWNLOAD_TOKEN_SECRET`; when missing, tokens are signed with a process-random secret and become invalid after restart.
2. No API-key authentication is enabled by default. Configure `API_KEY` if endpoints should not be public, and keep it out of query strings/logs.
3. Provider adapters depend on public third-party services. Their acceptable use and platform terms must be reviewed by the operator; access controls are not bypassed.
4. Rate limits use the Express process's in-memory store. Multi-instance deployments need a shared store or upstream gateway limits.
5. TLS termination and forwarded headers depend on the trusted Render proxy configuration. Verify `TRUST_PROXY` is not overly permissive when hosting elsewhere.
6. Routine dependency audit (`npm audit`) and container scanning should be part of release CI. Audit results can vary over time and must be refreshed before deployment.
7. The repository has not received an independent penetration test. SSRF hardening reduces risk but does not constitute a security guarantee.
8. Password strength is a local heuristic; avoid submitting real credentials to a public endpoint.

## Operational checklist

Set persistent signing key and optional API key in Render; narrow `CORS_ORIGINS`; retain only trusted public provider URLs; monitor 4xx/5xx rates; review dependency alerts; rotate credentials immediately if exposed; and verify `/health/ready` separately from `/status` provider health.
