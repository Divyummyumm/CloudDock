# Security

CloudDock handles long-lived Google Drive authorization. Treat the service and its database as sensitive. The current source provides the controls below, but the project has **not** passed the production release gate: the production build, lint, Docker build and live Google/Discord tests have not been run (see PRODUCTION_READINESS.md).

## Authentication architecture

- Discord is the CloudDock identity provider. OAuth uses the authorization-code flow and requests only `identify`.
- OAuth state is generated with 32 bytes of cryptographic randomness, stored as a SHA-256 hash with a ten-minute expiry, and bound to an HTTP-only browser cookie. Discord and Google use **separate cookies** (`clouddock_oauth_discord` / `clouddock_oauth_google`, `__Host-` prefixed in production) so parallel flows cannot overwrite each other. A callback must present a well-formed state equal to its provider's cookie, issued for that provider (and, for Google, for the signed-in CloudDock user); it is deleted atomically on first use (replay and concurrent use fail) and expired rows are purged periodically.
- Discord’s immutable user ID is unique in MariaDB. Username, display name, and avatar are refreshed on login.
- Session IDs contain 32 random bytes. MariaDB stores only the SHA-256 hash. Sessions expire after 14 days, are rotated on a new Discord login, and are deleted on logout. The current user can revoke other sessions or all sessions.
- Production cookies use the `__Host-` prefix, `Secure`, `HttpOnly`, `SameSite=Lax`, and `/` path. Development uses a separate non-`__Host-` cookie name over localhost HTTP.
- OAuth start endpoints reject cross-site fetch navigation. Cookie-authenticated state changes validate the request `Origin` against `APP_URL`.

## Google OAuth and token encryption

- Google Drive is connected independently of Discord using server-side OAuth. Drives connect with the read-only `drive.readonly` scope; the full `drive` scope (needed to upload to any folder and change sharing on existing files) is requested only when a person turns on upload & sharing for that one drive, and can be dropped again (the old credential is revoked at Google). The level is stored per drive and enforced on the server before any write reaches Google. Every write route checks the session, request origin, and a per-person feature switch. OAuth state is bound to the signed-in CloudDock user.
- Access and refresh tokens are encrypted with AES-256-GCM before they enter MariaDB. Each encryption uses a fresh 96-bit nonce and the authenticated 128-bit tag. The stored payload carries a format version; the token row also has `encryptionVersion`.
- `TOKEN_ENCRYPTION_KEY` must be base64 for exactly 32 random bytes. It is required in production and is not stored in MariaDB. The app fails production startup if it is missing or malformed.
- Key rotation: back up the database and key material securely; deploy a new `TOKEN_ENCRYPTION_KEY` and set the former key as `TOKEN_ENCRYPTION_KEY_PREVIOUS`; sign in as each CloudDock user and use Settings → Rotate credentials. The API reads only that user’s accounts, verifies/decrypts with the current key or previous key, encrypts with the new current key, and increments `encryptionVersion` in one transaction. Verify Google API access and that all intended users have rotated before removing the previous key. Keep a protected backup of the former key through the rollback window.
- A revoked Google refresh token marks that account `reauth_required`. Tokens and OAuth codes are not returned to the browser or intentionally logged.

## Data isolation

- User identity always comes from the session cookie, never a frontend-supplied user ID.
- Account reads and mutations use both account ID and authenticated user ID. Disconnects and nickname updates use an ownership-scoped database query.
- Every Drive client is built only after fetching an account with `{ id, userId }`; file metadata and downloads require that owned account ID. Google file IDs are not treated as globally unique.
- A Google permission lookup that fails is reported as unknown (`known: false`), never as “private” or “open”.
- `DriveFileCache` includes user/account ownership and a composite foreign key to the same owner’s account. It is not currently populated by the application.
- Account callbacks cannot attach an authorization to another CloudDock user because the consumed OAuth state is user-bound.

## API and file handling

- Inputs are validated with Zod. Prisma parameterizes database operations.
- No cross-origin API access is enabled. Security headers include CSP, frame denial, MIME sniffing protection, and a restrictive referrer policy. Nginx redirects HTTP to HTTPS and adds HSTS.
- A fixed-window in-memory request limiter protects OAuth, Drive and admin routes, with additional per-user limits on upload, transfer, download and file writes. The client address is the entry `TRUSTED_PROXY_HOPS` places from the right of `X-Forwarded-For` (default 1 = the bundled Nginx, which overwrites the header), so a forged leading entry is ignored. It is bounded to 10,000 entries, per process, and resets on restart. **It is not shared between replicas**: run a single app replica (as docker-compose.yml does), set `SESSION_CACHE_MS=0`, and add a shared store (for example Redis) before scaling out. Nginx adds a second, independent layer (`limit_req`, `limit_conn`, body-size and timeout limits).
- File names are sanitized for `Content-Disposition`; downloads are authorized on the server and streamed from Google. CloudDock does not execute uploaded files.
- Uploads stream to Google without touching disk (so there are no temporary files). Before anything is sent, the first bytes are sniffed: images and PDFs must match their declared type, Office/zip types must be real zip containers, generic types are replaced by the detected type, and executables (PE/ELF/Mach-O) are refused unless `UPLOAD_BLOCK_EXECUTABLES=false`. File names are normalised (path separators, control/bidi characters, reserved names removed) and size is enforced both from `Content-Length` and while streaming. This is signature-level validation, not malware scanning.
- Downloads and previews are served with `nosniff` and a restrictive CSP; only a short allow-list (PNG/JPEG/GIF/WebP/PDF/plain text, plus Google-native files rendered as PDF) can be previewed inline. SVG and HTML are never rendered inline.
- Cross-drive transfer validates the source, then the destination, then copies, then verifies the new file with Google (MD5, else size, else conversion check). The source is touched only after verification and only for an explicit `move`, and then it is moved to Google’s trash, not permanently deleted. A failed or unverifiable copy is removed and the source is left as it was.
- Permanent deletion requires the file to be in the trash already and an explicit `confirm=permanent`.
- Error responses omit provider tokens, stack traces, and database error details. Audit entries record login, logout, account connect/disconnect/rename, key rotation, and file operations (upload, rename, star, trash, restore, move, copy, permanent delete, transfers, link changes, rejected uploads) without credentials or session IDs.

## Known gaps

- **CSP still allows `'unsafe-inline'` for scripts and styles.** Removing it needs per-request nonces via Next.js’s proxy/middleware and dynamic rendering for every page; that was not attempted because it cannot be verified without a production build. Mitigations in place: `object-src 'none'`, `base-uri 'self'`, `frame-ancestors 'none'`, `form-action 'self'`, a narrow `img-src`/`connect-src`, and no user-controlled HTML rendering.
- Rate limiting and the session cache are per process (see above).
- Key rotation is manual per user (Settings → Rotate credentials); there is no bulk re-encryption job, and token ciphertext is not bound to its row (no AAD).
- No malware scanning of uploads; no backup scheduler or monitoring.

## Environment variables

See [.env.example](.env.example). Never commit `.env` or place secrets in a Docker image. Required production values include:

- `APP_URL` (HTTPS origin only)
- `DATABASE_URL` (private MariaDB connection)
- `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`
- `DISCORD_ADMIN_USER_IDS`: comma-separated Discord snowflake IDs used for server-side admin role checks. Keep this deployment setting restricted; never accept an admin claim from the browser.

The `/admin` panel and `/api/admin/overview` endpoint are restricted using the authenticated user’s Discord ID and this environment setting. The panel exposes account metadata and audit events only; it does not expose Drive contents, OAuth credentials, or session secrets. Recheck the admin role in every future admin endpoint.
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`
- `TOKEN_ENCRYPTION_KEY` (base64 32-byte key)
- `TOKEN_ENCRYPTION_KEY_PREVIOUS` temporarily during rotation

Production instrumentation refuses startup when required credentials, HTTPS origin, or encryption-key format are invalid. Do not put a real production `.env` into logs, shell history, support tickets, or source control.

## Deployment and infrastructure

- The new Compose file creates its own `clouddock_mariadb_data` volume and private backend network. MariaDB has no published port. It is a local, isolated setup because this workspace had no surviving infrastructure configuration to reuse.
- The app runs as a non-root user in the runtime image. Nginx is the only service that publishes ports, and the sample proxy requires externally provisioned TLS files under `deploy/certs/`.
- Before using a shared MariaDB or Nginx installation, inspect its actual Compose project, network, database name, backups, and proxy rules; connect CloudDock to the existing network without replacing existing services or volumes.
- Apply the reviewed migration with `npm run db:migrate:deploy`. It is an initial create-only migration; do not use `prisma db push`, reset, or destructive migration commands against an existing database.
- Back up MariaDB regularly, encrypt backups, store encryption-key backups separately from database backups, and test recovery into an isolated instance. No backup scheduler or monitoring integration is included yet.

## Dependency and operational notes

- The lockfile pins the Prisma CLI/client and adapter versions. The last successful install reported zero vulnerabilities. A later direct `npm audit` request could not reach the npm registry, so rerun `npm audit --audit-level=high` in a network-enabled CI job before release.
- No Docker executable is installed in the current environment; Compose syntax, image behavior, Nginx TLS, and runtime hardening have not been validated here.
- Broad Drive access is restricted by Google. Complete OAuth verification and any required security assessment before public launch.
- There is no structured-log collector, audit-log retention job, alerting, backup automation, distributed rate limiter, or dependency-update automation in this initial foundation.

## Security tests and release gate

The current automated suite verifies AES-GCM round-trip/tamper detection, random nonces, and one-way session hashing. TypeScript and lint checks are separate. Mocked route tests and live OAuth integration tests have not been implemented.

Before calling CloudDock production-ready, add and pass tests for unauthenticated APIs; two-user account/file IDOR; forged/replayed OAuth state; session expiration, rotation and revocation; CSRF; rate-limit behavior; revoked Google credentials; file download ownership; and production startup with missing secrets. Review Nginx/TLS, Docker permissions/networks/volume backups, audit retention, and all high/critical dependency advisories. No Google/Discord credentials or production database were available in this workspace, so those integration and infrastructure release checks remain pending.
