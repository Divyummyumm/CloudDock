# CloudDock

CloudDock is a Next.js application for signing in with Discord and browsing multiple Google Drive accounts in one workspace. Files remain in their original Google accounts. CloudDock can upload files, copy links, change who can open a link, and (on drives with upload & sharing turned on) rename, star, move, trash, restore, copy and permanently delete files, and copy or move a file between two of your drives with verification. Nothing is deleted or moved unless you ask for it.

## Repository inspection

The supplied workspace contained no CloudDock source, database schema, Docker Compose file, Nginx configuration, or existing repository history. Only the generated `work/` and `outputs/` directories were present. No surviving MariaDB or proxy configuration was available to inspect or reuse, and Docker is not installed in the current environment. This project therefore adds an isolated MariaDB Compose service and a new Nginx example; it does not modify or claim to connect to shared production infrastructure.

## Implementation checklist

- [x] Inspect the workspace and record absent infrastructure.
- [x] Establish Next.js, React, TypeScript, Tailwind dependency, Lucide, Prisma, MariaDB, and Google API structure.
- [x] iOS-style interface: tab bar on phones, sidebar on wide screens, Dark (default), Light and Automatic appearance, bottom sheets, and empty/loading/error states.
- [x] Add Discord OAuth, state validation, hashed database sessions, logout, and session revocation.
- [x] Add independent Google OAuth, AES-256-GCM token storage, account rename/disconnect, and reauthorization status.
- [x] Add unified and account-scoped Drive listing, folder navigation, search, type/account filters, sorting, pagination, storage analytics, metadata, and streaming downloads.
- [x] Add a non-destructive initial Prisma migration, environment template, Dockerfile, isolated Compose services, and Nginx HTTPS example.
- [x] Add security documentation and automated encryption tests.
- [x] Add a Discord-ID-gated admin panel with a user directory, connection totals, active session count, and recent audit activity.
- [ ] Add live Discord and Google OAuth credentials and test against real providers.
- [ ] Connect a real MariaDB service and apply the initial migration in the intended environment.
- [ ] Complete mocked API authorization tests, an accessibility review on real devices, and a production Docker/Nginx review.
- [x] Add uploads to any connected drive, copy link, link access (private / anyone with the link / public), and an Apple-web style three-dot menu.
- [x] Rebuild the admin panel: stat cards, sign-up switch, per-person status, last seen/login, Features, Remove/Restore access and Delete.
- [x] Per-drive access: drives connect view-only (`drive.readonly`); upload & sharing (`drive`) is turned on per drive, and the server refuses writes on view-only drives.
- [ ] Re-verify uploads and sharing against real Google accounts, and complete Google's restricted-scope verification for the `drive` scope.

## Stack

- Next.js App Router, React, TypeScript, and Tailwind CSS dependency
- Lucide React icons and a custom responsive CSS design system
- MariaDB with Prisma ORM and the Prisma MariaDB driver adapter
- Discord OAuth 2.0 (`identify`) and Google Drive API v3 (`drive.readonly` by default, `drive` per drive)
- Docker Compose and Nginx reverse proxy examples

This implementation uses Next.js route handlers as its only backend. There is no separate Express service.

## Local setup

Requirements: Node.js 22, npm, and a MariaDB 10+ database. Docker Compose can provide an isolated local database when Docker is available.

1. Copy `.env.example` to `.env` and replace all placeholders. Generate the encryption key with:

   ```powershell
   node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
   ```

2. Set `APP_URL=http://localhost:3000` for local development and configure these exact callback URLs in Discord and Google:

   - `http://localhost:3000/api/auth/discord/callback`
   - `http://localhost:3000/api/auth/google/callback`

3. Start the isolated database if using Compose, then apply the migration:

   ```powershell
   docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d mariadb
   docker compose --profile migration run --rm migrate
   ```

   Or point `DATABASE_URL` at a MariaDB service you already operate. No database is bundled into the application image.

4. Start the application:

   ```powershell
   npm ci
   npm run dev
   ```

`npm run dev` generates the Prisma client first and starts Next.js with its default Turbopack bundler. `npm run build` creates the standalone production build. Prisma CLI commands read `.env` through `prisma.config.ts`.

For hosted MariaDB URLs, `DATABASE_URL` supports `ssl-mode=REQUIRED`, `VERIFY_CA`, or `VERIFY_IDENTITY`; these modes enable TLS with certificate validation. `ssl-mode=DISABLED` turns TLS off. Omit the query parameter when your database does not require TLS.

## OAuth configuration

Discord requires the client ID/secret, the exact callback above, and `DISCORD_ADMIN_USER_IDS`. Set the latter to the numeric Discord user ID for each administrator, separated by commas. Enable Developer Mode in Discord, copy your user ID from your profile, and put it in `.env`. `/api/auth/me` reports `isAdmin` for signed-in admins; server-side admin operations must check this role and never trust a client-supplied value. Production startup refuses to run without at least one valid admin ID. Discord's only requested scope is `identify`.

Google requires a web OAuth client, the exact callback, and both `https://www.googleapis.com/auth/drive.readonly` and `https://www.googleapis.com/auth/drive` on your OAuth consent screen. Every drive is first connected with `drive.readonly` only. Pressing **Turn on upload & sharing** for a drive (Settings → the drive, or the Upload sheet) sends you back to Google to grant `drive` for that one drive; **Switch to view-only** revokes the full credential at Google and asks for view-only again. The level is saved per drive (`GoogleAccount.accessLevel`) and checked on the server for every upload and link-access change. Drives connected before this update start as view-only in CloudDock, but their stored credential may still hold full access: disconnect and reconnect them once (disconnect revokes at Google). CloudDock requests offline access so it can refresh Drive credentials server-side. Google classifies broad Drive access as restricted; complete Google verification and any required security assessment before public availability.

Production startup refuses to run if required credentials, an HTTPS `APP_URL`, or a valid 32-byte base64 encryption key are missing. OAuth secrets and tokens never go to browser storage or API responses.

## More documentation

[SECURITY.md](SECURITY.md) · [AUDIT_REPORT.md](AUDIT_REPORT.md) · [SECURITY_TEST_REPORT.md](SECURITY_TEST_REPORT.md) · [PRODUCTION_READINESS.md](PRODUCTION_READINESS.md) · [API_DOCUMENTATION.md](API_DOCUMENTATION.md) · [CHANGES.md](CHANGES.md)

## Main routes

| Route | Purpose |
| --- | --- |
| `/api/auth/discord` | Start Discord sign-in |
| `/api/auth/discord/callback` | Validate state and establish a session |
| `/api/auth/me` | Return the signed-in profile |
| `/api/admin/overview` | Admin-only aggregate counts, user directory, and security audit events |
| `/api/auth/logout` | Revoke the current session |
| `/api/auth/sessions` | List/revoke active sessions |
| `/api/auth/google` | Start a Google Drive connection |
| `/api/auth/google/callback` | Exchange Google code and store encrypted tokens |
| `/api/google/accounts` | List accounts owned by the current user |
| `/api/google/accounts/:id` | Rename or disconnect an owned account |
| `/api/google/accounts/rotate-tokens` | Re-encrypt the current user’s saved tokens during key rotation |
| `/api/drive/files` | List/search Drive files, with account/folder/type filters and a composite cursor |
| `/api/drive/search` | Search shortcut for the file listing API |
| `/api/drive/files/:id` | Fetch authorized file metadata (requires `accountId`) |
| `/api/drive/files/:id/download` | Stream an authorized file download (requires `accountId`) |
| `/api/drive/storage` | Read actual Google storage quota values |
| `POST /api/drive/upload` | Stream one file to a chosen drive/folder (`accountId`, `folderId`, `name` query; raw file as the body). Needs the `upload` feature |
| `/api/drive/files/:id/share` | `GET` current link access; `PUT {accountId, access: private\|link\|public}` to change it. `PUT` needs the `share` feature |
| `/api/admin/users/:id` | Admin: `PATCH` `{status}` (remove/restore access) or `{features}`; `DELETE` erases the person |
| `/api/admin/settings` | Admin: `PUT {signupsOpen}` |

Every account and file lookup derives the CloudDock user from the session and verifies ownership server-side. The unified listing requests one page per account; an account failure is isolated and returned as a partial result.

## Data and limitations

Drive metadata is fetched on demand and is not written into `DriveFileCache` yet. The overview reports values only when Google returns them; it does not fabricate file counts or storage data. File operations (rename, star, move, trash, restore, copy, permanent delete, cross-drive transfer) need a drive with upload & sharing turned on and are enforced on the server; the web menu exposes star, rename, trash, restore, permanent delete and preview, while move, copy and cross-drive transfer are API-only for now (see API_DOCUMENTATION.md). File activity is recorded in the audit log and readable per person at `GET /api/drive/activity`. Previews stream through CloudDock for images, PDF and plain text, and render Docs/Sheets/Slides/Drawings as PDF. Downloads of Google-native files can be PDF, Office (docx/xlsx/pptx) or txt/csv/png where Google supports it. **Not implemented:** persistent metadata caching (`DriveFileCache` is still unused), and in-app UI for move/copy/transfer.

The in-memory rate limiter is per Node.js process. For multiple app replicas, add a shared rate-limit store before public launch. The current automated tests cover cryptographic primitives only; provider callbacks, IDOR scenarios, session expiry/replay, CSRF, and API behavior still need integration tests.

See [SECURITY.md](SECURITY.md) for security architecture, limitations, key rotation, deployment, backup, and release gate details.

## Uploads, links and the admin panel

- **Upload**: the Upload button (sidebar, Home, and every file list) opens a sheet where you pick the destination drive. Inside a folder, files go to that folder; otherwise to the top of the drive. Files stream through the server to Google without being stored. `UPLOAD_MAX_MB` (default 2048) caps one file; `deploy/nginx.conf` allows 2 GB bodies with request buffering off.
- **Link access**: "Share & link access…" in the three-dot menu (or Info sheet). *Private* removes the "anyone" permission, *Anyone with the link* creates it without search discoverability, *Public* makes it discoverable. Only the link permission is touched; people you shared with directly keep access. Google Workspace policies can still block public links.
- **Admin**: `DISCORD_ADMIN_USER_IDS` are the super users. They can't be blocked or deleted from the panel and can always sign in even when sign-ups are off. *Remove access* deletes the person's sessions immediately and refuses their next login; *Restore access* undoes it. *Features* switches Upload / Share / Download per person, enforced on the server. "Online now" means seen in the last 2 minutes. "Pending" counts people with status `pending`; nothing sets that status yet, so it stays 0 until an approval flow is added.
- **Upgrading**: run `npm run db:migrate:deploy` (adds `User.status`, `lastSeenAt`, `lastLoginAt`, `features` and the `AppSetting` table; existing people become `active`).
