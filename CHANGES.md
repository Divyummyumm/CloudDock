# Changes (hardening pass, December 2026)

## Security
- OAuth: Discord and Google now use separate state cookies, so parallel flows can’t overwrite each other. State checking moved into `src/lib/oauth-core.mjs` (format, cookie binding, provider, owner binding, expiry, atomic single use). Expired states and sessions are purged.
- Rate limiting: the client address is no longer the first (forgeable) `X-Forwarded-For` entry; it is taken relative to `TRUSTED_PROXY_HOPS`. Per-user limits added for upload, download, file writes and transfers.
- Uploads: content sniffing, type/content agreement, executable blocking (configurable), file-name sanitising.
- Downloads/previews: sandboxing CSP, `nosniff`, safe `Content-Disposition`, `canDownload` respected.
- Google permission lookups that fail are reported as unknown instead of private. Drives marked `reauth_required` are refused cleanly (409 `reauth`); only a definite revoked/invalid grant marks a drive for reconnection.
- Production startup validation moved to `src/lib/env-core.mjs`: also requires `APP_URL`, rejects placeholders and low-entropy keys, validates `TOKEN_ENCRYPTION_KEY_PREVIOUS` and `TRUSTED_PROXY_HOPS`.
- Headers: HSTS from the app in production, COOP/CORP, wider Permissions-Policy.
- Nginx: request/connection rate limits, 1 MB body default (2 GB only on upload), slow-client timeouts, no response buffering for Drive routes, `server_tokens off`.
- Compose: app container `no-new-privileges`, all capabilities dropped, memory and PID limits, `TRUSTED_PROXY_HOPS=1`.

## Login page
- Full-screen looping sky video background (`public/video/`: 1080p 0.5 MB, 720p for phones, poster frame for reduced-motion and slow loads), nav, headline and Discord sign-in over it. Audio was stripped from the source file.

## Features
- Renamed to CloudNest with a new teal cloud-and-nest logo (app mark, login page, browser tab icon, home-screen/PWA icons). A real `favicon.ico` is included too, because browsers ask for `/favicon.ico` first and keep old ones cached for a long time. Internal names (cookie names, database and Docker names, env vars) are unchanged so nobody is signed out and deployments keep working.
- Folders: create (`POST /api/drive/files`), delete (moves the folder and its contents to the trash; permanent delete from Trash), upload whole folders (drag onto the page or “Choose folder”) with their structure recreated and merged into same-named folders.
- Drag and drop: drag an item onto a folder to move it; drag files or folders from your computer onto a folder row or anywhere on the page to upload there. Uploads that hit the rate limit wait and retry.
- Sort menu (top right of the file view): date modified, name and size, each in both directions.
- “Move to…” in the file menu opens a folder picker (browse into folders, then “Move here”). Dragging near the top or bottom edge now scrolls the page so long lists can be dragged from end to end.
- Filters: Owner (Everything / Owned by me / Shared with me) and a Documents type.
- Fix: rename/star/trash/delete on a shortcut now act on the shortcut itself, not on what it points to.
- Drive file operations (full-access drives only): rename, star/unstar, trash, restore, move, copy, permanent delete (trashed files only, explicit confirm).
- Safe cross-account copy/move with verification; Docs/Sheets/Slides are exported to Office format and re-imported as native files.
- Inline preview (images, PDF, text; Docs/Sheets/Slides/Drawings as PDF). Download formats for Google-native files: PDF, docx/xlsx/pptx, txt/csv/png where supported.
- Per-person file activity: `GET /api/drive/activity`.
- Web menu: Preview, Add/Remove star, Rename, Move to trash, Restore, Delete permanently.

## Not changed / not done
- No database migration (no schema change). `DriveFileCache` is still unused: persistent metadata caching was **not** implemented.
- Move/copy/transfer have no web UI yet (API only).
- CSP `'unsafe-inline'` remains (see SECURITY.md → Known gaps).
- Not run in this pass: production build, ESLint, Docker build, Nginx config test, live Google/Discord tests (see PRODUCTION_READINESS.md).

# Changes (December 2026)

## Faster loading (latest)
- Session check is cached for 15 s (cleared at once when an admin blocks/removes/changes someone, on logout, and on "sign out other devices"). A page load went from about 2 database queries per request to about 0.
- `/api/auth/me` no longer runs a second query; the app asks for profile and drives at the same time, and starts the storage request immediately.
- `npm run db:ping` measures the round trip to your database. If it is slow (over ~120 ms), move the database closer; that beats any code change.
- `npm run dev` compiles each page on first visit and is much slower than the real thing. Judge speed with `npm run build` then `npm start`.

## Lower-risk Drive access
- New drives connect **view-only** (`drive.readonly`). Upload & sharing is turned on **per drive** from Settings or the Upload sheet; Google asks for approval again for just that drive.
- **Switch to view-only** revokes the drive's current credential at Google, then asks for view-only access.
- The server refuses upload and link-access changes on a view-only drive (error code `upgrade`), independent of the UI. Reads still work.
- Fixed: database error 1243 (`Unknown prepared statement handler`) on hosted databases (`pipelining: false`).
- Fixed: `npm run dev` stopped at `prisma generate` when `.env` was missing.

### Needs your action
- Run `npm run db:migrate:deploy` (adds `GoogleAccount.accessLevel`, default `read`).
- Make sure both `drive.readonly` and `drive` are on the Google consent screen.
- Drives connected earlier show as view-only. Their old credential may still be full access: Disconnect and reconnect each once.
- Not verified against real Google accounts (the consent hand-off and the revoke call). Verified with a real database: all three migrations apply, writes on a view-only drive return 403 `upgrade`, another person's drive returns 404, and the consent URLs carry the right scope.

## Added
- Upload files to any connected drive (and folder), with progress, multiple files, drag and drop.
- Copy link, and change a file or folder's link access: Private, Anyone with the link, Public.
- Three-dot menu on every file (list and grid) plus right-click, drawn as an Apple-web popover (bottom sheet on phones).
- Admin panel rebuilt: Total / Online now / Pending / Blocked cards, sign-up switch, user table with status, last seen, last login, drives, Features, Remove/Restore access, Delete.
- Per-person feature switches (upload, share, download) enforced server-side.
- Blocked people are signed out immediately; closed sign-ups are enforced at Discord login.

## Changed
- Google scope is now `drive` (was `drive.readonly`). Existing drives must be reconnected once to upload or share.
- `/admin` now opens the in-app admin screen.

## Needs your action
- Run the new migration `20261205000000_admin_panel`.
- Add the `drive` scope to the Google consent screen; reconnect your drives.

## Not verified
Real Google/Discord accounts. Type check, lint, production build, existing tests and a fake-Drive test of the link-access logic pass.

# Earlier changes

## Bugs fixed
- Discord sign-in was blocked by the CSP `form-action` rule (it applies to redirects in Chrome and Safari).
- Search always failed: Google rejects `orderBy` together with `fullText` queries.
- The Images filter matched nothing.
- Sorting only reordered the page already loaded; it is now sent to Google.
- Folders opened from Starred or Shared were filtered down to starred/shared children only.
- "Load more" could repeat files after a drive failed, or append to a different list.
- Sign-in and Drive-connection errors were never shown to the user.
- Connecting a drive without granting file access was saved as a working drive.
- The documented local setup could not reach MariaDB from the host.
- Admin session counts included expired sessions.
- Download was offered for folders; tapping the profile picture signed out without asking.

## Interface
Rewritten in an iOS style (`src/components`, `src/app/globals.css`). Placeholder controls
(notifications, help, fake status and stats) were removed.

## Not verified
Real Google and Discord accounts, Docker, and Nginx. Drive responses were simulated in browser tests.
