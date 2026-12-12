# GHOST API

A CommonJS Express API for social-media URL resolution, media inspection and image transformation, text and creative utilities, developer tools, and truthful operational monitoring. The application preserves the original `/api/download/*` and `/api/ephoto/*` entry points while adding a maintained `src/` architecture.

## Important provider limitation

Third-party platform access can change or require login. GHOST API does not bypass authentication or access controls. A provider failure is returned as an error, never as an empty success or a fabricated download URL. Instagram/Facebook/Threads access may require an operator-configured provider, and public instances can rate-limit or disappear. See `docs/AUDIT.md` and `docs/ENDPOINT_VERIFICATION.md` for the verified state at this change.

## Requirements and quick start

- Node.js 20 or newer
- FFmpeg is bundled through `ffmpeg-static`; deployments may override `FFMPEG_PATH`

```bash
npm ci
cp .env.example .env
npm start
```

The API listens on `PORT` (default `3000`). Open `/` for the API landing page, `/home` for the runtime dashboard, `/dashboard/` for the searchable endpoint and provider console, `/docs` for Swagger UI, `/changelog` for the recorded release notes, `/contact` for repository support links, `/docs/openapi.yaml` for the API definition, and `/api/catalog` for endpoint discovery. The original `public/index.html` remains available at `/public/index.html`.

## Tests

```bash
npm test
npm run check
npm run test:smoke
```

Unit tests stub upstream calls where needed. The smoke script validates the running service's local endpoints and response contract; it does not prove any external platform integration works.

## Configuration

Copy `.env.example` and set `DOWNLOAD_TOKEN_SECRET` to a random, persistent secret before production use. Other settings include `API_KEY`, `CORS_ORIGINS`, provider instance lists, timeouts, health interval, and media limits. Do not commit `.env` or credentials.

## Render deployment

Connect the repository to Render using the included `render.yaml` blueprint. Set `DOWNLOAD_TOKEN_SECRET` and any optional provider credentials/URLs in Render's environment settings. The web service uses `npm start` and `process.env.PORT`, and checks `/health/ready`. Verify `/health/ready`, `/status`, `/docs`, and the dashboard after deployment. A repository change does not modify Render environment variables or deploy the service.

## Documentation

- [Full API documentation](docs/API_DOCUMENTATION.md)
- [OpenAPI 3.1 specification](docs/openapi.yaml)
- [Repository audit](docs/AUDIT.md)
- [Endpoint verification report](docs/ENDPOINT_VERIFICATION.md)
- [Security audit](docs/SECURITY_AUDIT.md)
- [Contributing](CONTRIBUTING.md)
- [Changelog](CHANGELOG.md)
