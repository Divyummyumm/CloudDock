# Production readiness

**Status: NOT READY** for production. Suitable to take to **staging** once the mandatory checks below pass.

## Mandatory before staging
1. `npm ci && npx prisma validate && npx prisma generate && npx tsc --noEmit && npm run lint && npm test && npm run build` — none of these could be run in the hardening environment; new TypeScript (routes, `files.tsx`) has never been compiled.
2. `docker build .` and `docker compose --profile production up` against a staging domain with test credentials.
3. `nginx -t` for `deploy/nginx.conf` (e.g. `docker run --rm -v $PWD/deploy/nginx.conf:/etc/nginx/conf.d/default.conf:ro nginx:1.30.8-alpine3.24 nginx -t` — it needs the TLS files present, or a stub).
4. `npm run db:migrate:deploy` on a **copy** of the database first. This release adds no migration.

## Mandatory before production
5. Live tests with real Discord and Google accounts: both OAuth flows (including both started at once), revoke, refresh, upload (including a rejected type), rename/trash/restore/move, a cross-account copy and move, preview, Docs/Sheets/Slides export.
6. `npm run test:integration` against staging with two real sessions (isolation checks).
7. Decide on the CSP: `'unsafe-inline'` scripts remain (SECURITY.md → Known gaps).
8. Google OAuth verification / security assessment for the restricted `drive` scope.
9. Backups and restore test; monitoring.

## Known issues
- CSP `'unsafe-inline'` (script and style).
- Per-process rate limiter and session cache: run one app replica.
- No persistent metadata cache (`DriveFileCache` unused).
- Move, copy and cross-drive transfer have no web UI yet (API only).
- Rename uses a browser prompt; permanent delete uses a browser confirm.
- No malware scanning; signature checks only.
- Admin “Pending” status is never set.

## Safe deployment commands (run on staging first; none are destructive)
```bash
git status && git log -1                      # confirm what you are deploying
cp .env .env.backup                           # keep your existing env untouched
docker compose build app                      # build only
docker compose --profile migration run --rm migrate   # prisma migrate deploy (no migration in this release)
docker compose up -d app                      # restarts only the app service
docker compose --profile production up -d nginx
docker compose ps && docker compose logs --tail=50 app
```
Never use `down -v`, `prisma migrate reset`, or `db push`. Set `TRUSTED_PROXY_HOPS` to match the number of proxies in front of the app; if you share a host Nginx with other projects, merge the rate-limit zones and location blocks from `deploy/nginx.conf` into your existing site instead of replacing shared configuration.
