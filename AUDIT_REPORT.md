# Audit report

Scope: the CloudDock source as uploaded (`CloudDock-fixed_5.zip`), reviewed by reading the code. Original preserved as a git checkpoint commit and as `original-backup.zip`. No database, volume, container or production setting was touched.

## Already sound (kept as is)
- 32-byte random session tokens, only SHA-256 hashes stored; HttpOnly + Secure (`__Host-` in production) + SameSite=Lax; rotation on login; logout and revoke-all; blocked users lose sessions immediately.
- Every Drive client is created from `{ id, userId }`; other users’ account IDs return 404. Write routes require a per-drive full grant, enforced on the server.
- AES-256-GCM with random 96-bit nonces, 128-bit tag, version prefix; production refuses to start with bad key material; key rotation with a previous key.
- Zod validation on every route; Prisma parameterised queries; Drive query escaping; tokens never sent to the browser.
- Non-root runtime image; MariaDB on an internal network with no published port.

## Findings and what was done
| # | Finding | Severity | Status |
|---|---|---|---|
| 1 | One OAuth state cookie shared by Discord and Google; starting both flows in one browser let one overwrite the other | Medium | Fixed (separate cookies) |
| 2 | Rate limiter keyed on the first `X-Forwarded-For` entry (client-forgeable) | Medium | Fixed (hop-relative; per-user limits added) |
| 3 | Upload trusted the browser’s MIME type and name | Medium | Fixed (sniffing, executable block, name sanitising) |
| 4 | Failed Google permission lookup was shown as “private” | Medium | Fixed (`known: false`, UI notice) |
| 5 | Expired OAuth states/sessions were never purged | Low | Fixed |
| 6 | Production env check missed `APP_URL`, placeholders in some vars, weak keys, bad previous key | Low | Fixed |
| 7 | Nginx: 2 GB body limit and no request/connection limits on every route | Medium | Fixed |
| 8 | Downloads served with the file’s own stored type and no CSP | Low | Fixed (octet-stream + sandbox CSP) |
| 9 | Compose app container kept default capabilities, no resource limits | Low | Fixed |
| 10 | Docs/Sheets/Slides could only be downloaded as PDF; no preview, rename, move, trash, etc. | Feature gap | Implemented (see CHANGES.md) |
| 11 | CSP allows `'unsafe-inline'` scripts | Medium | **Open** (unverifiable without a build) |
| 12 | Rate limiter and session cache are per process | Low (single replica) | **Open** (documented; single replica) |
| 13 | `DriveFileCache` never populated (no persistent metadata cache) | Feature gap | **Open** |
| 14 | No ciphertext-to-row binding (AAD); manual per-user key rotation | Low | **Open** |
| 15 | Admin “Pending” status is never set | Cosmetic | **Open** |

## Reviewed, no change needed
Session cookie settings, logout/revoke-all, admin route guards (each re-checks the Discord ID server-side), account disconnect/rename ownership checks, share route feature gating, database indexes and the composite owner foreign key on `DriveFileCache`, migrations (forward-only, no destructive statements).

## Limits of this audit
Code was read, not run against real Google/Discord. Dependencies could not be installed in the audit environment, so the application was not type-checked against its real dependencies, linted or built.
