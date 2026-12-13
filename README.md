# Kish API

Express/CommonJS API for Kish. Requires Node.js 22.19 or later.

## Authentication and usage

Every route under `/api/*` requires a registered key, supplied as `?apikey=...` or the `X-API-Key` header. The single public API health exception is `GET /api/ai/health`. Existing public pages and status routes (`/`, `/docs`, `/status`, `/runtime`, `/endpoint-status`, `/health`) remain public. `GET /checkapikey` looks up only the supplied account and returns its real account/usage data; it does not consume quota. Unknown keys are not accepted, including a key named `gifted` unless an administrator explicitly registers it.

Keys use per-account daily quotas reset on the UTC date boundary. The middleware atomically reserves one unit before protected endpoint work to prevent concurrent requests from exceeding the limit. Requests completed with HTTP status 400 or greater, and aborted responses, refund that unit. Existing global server request statistics are separate and are not the source of API-key usage. Authentication failures never consume a user's quota.

New keys default to `FREE_DAILY_LIMIT` (1,000) or `PREMIUM_DAILY_LIMIT` (10,000); a per-account limit may be set by the admin. Expiration is optional/configurable per account. No payment or automatic public registration integration is provided.

## Configuration

Copy `.env.example` to `.env` for local use and set a unique, high-entropy `ADMIN_SECRET`. Never commit `.env` or share the admin secret. Configure `DATA_DIR` as a writable absolute path in production. The JSON database is written atomically and serialized for a **single Node.js process**. Running multiple instances against separate files will cause inconsistent quotas; multiple instances require a shared transactional database, which is not implemented here.

### Render persistent storage

Render's ordinary service filesystem is not guaranteed to survive restarts or deployments. Attach a persistent disk to the service, choose its mount path (for example `/var/data`), and set `DATA_DIR=/var/data`. Ensure the service user can write there. Back up that disk separately. If `DATA_DIR` is unset, the app uses the repository's `database` directory, which is suitable for local development only and must not be assumed persistent on Render. The live `database/apikeys.json` file is excluded from Git to prevent customer keys and usage data from being committed; it is initialized as `{}` on first use. The committed `database/apikeys.json.example` is only a blank template.

## Admin management API

All admin routes require the `X-Admin-Secret` header. Never put the admin secret in a query string. Example:

```sh
curl -X POST http://localhost:3000/admin/keys \
  -H "X-Admin-Secret: $ADMIN_SECRET" \
  -H 'Content-Type: application/json' \
  -d '{"username":"Customer","plan":"Free","expiryDate":"2027-12-14T00:00:00Z","customMessage":"Welcome to Kish API"}'
```

The create response reveals the generated key once; deliver it privately to that customer. Key IDs in admin URLs are the 64-character `id` returned by both create and list operations. List returns the last four characters only, not full keys.

- `POST /admin/keys`: create a random key; JSON body supports `username`, `plan` (`Free`/`Premium`), `limit`, `expiryDate`, `customMessage`, and object `metadata`. On creation, the full generated API key is returned once.
- `GET /admin/keys`: list safe account summaries, `id`, and `keySuffix`.
- `GET /admin/keys/:id/stats`: show one account's statistics.
- `PATCH /admin/keys/:id`: update `username`, `plan`, `limit`, `expiryDate`, `customMessage`, or `metadata`; use `{"status":"Disabled"}` / `{"status":"Active"}` to disable/enable, or `{"resetUsage":true}` to reset usage.
- `DELETE /admin/keys/:id`: permanently remove an account.

Generate an administrator secret using a secure password manager or `openssl rand -hex 32`. Set it in the host's secret/environment settings; do not place it in source control.

## Local development and tests

```sh
npm install
cp .env.example .env
# Set ADMIN_SECRET in .env before using /admin routes
npm test
npm start
```

The automated tests exercise all discovered mounted API routes, key creation/validation, quota enforcement and refund, UTC reset, concurrent reservations, header-based authentication, admin CRUD, public routes, private health probes, and persistence through a separate Node.js process without relying on external scraper providers.

## Limitations

- JSON locking/serialization is process-local and only safe for one server process/instance. Use a shared transactional database for horizontal scaling.
- Protect `DATA_DIR` with disk access controls and backups; it contains registered API keys in plaintext because the API must verify supplied keys. Treat it as sensitive data.
- The pre-existing status/request counter uses a separate local JSON file and is best-effort; it is not the quota database and may not persist on ephemeral hosts.
- Existing scraper providers and network availability remain external dependencies; this change does not claim to verify their live behavior.
