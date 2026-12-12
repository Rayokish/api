# Contributing

## Development

Use Node.js 20+. Install with `npm ci`, copy `.env.example` to `.env`, and run `npm test`, `npm run check`, and `npm run test:smoke` before proposing a change.

## Engineering rules

- Keep existing public routes compatible unless a change is justified and documented.
- Never fabricate media URLs or represent nested provider failure as success.
- Never bypass login, platform restrictions, or private access controls.
- Validate all input; URL fetching must use the SSRF-safe client and DNS/redirect checks.
- Add tests and update `docs/openapi.yaml` and API docs for every route.
- Keep credentials in the runtime environment, not source or logs.
- Use provider adapters with bounded retries, timeouts, and recoverable circuit breakers.
- Health checks must remain lightweight and must not download content.

## Pull requests

Use a focused feature branch. Explain behavior changes, provider dependencies, verification (unit/mocked vs live), security implications, and deployment variables. Do not commit `.env`, generated media, `node_modules`, or runtime cache data.
