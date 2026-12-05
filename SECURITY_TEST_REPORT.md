# Security test report

## What was actually run
`npm test` equivalent (`node --test tests/*.test.mjs`) in the hardening environment: **63 tests, 63 passed, 0 failed.** These are offline unit tests of the security logic, which lives in dependency-free modules (`src/lib/*-core.mjs`) so it can be tested without a database or network.

| Requirement | Covered by | Result |
|---|---|---|
| Invalid / replayed OAuth state, concurrent replay | `tests/oauth.test.mjs` | pass |
| Discord vs Google state isolation, separate cookies | `tests/oauth.test.mjs` | pass |
| Google state bound to the signed-in user | `tests/oauth.test.mjs` | pass |
| State expiry, strict callback URL | `tests/oauth.test.mjs` | pass |
| Rate limiting, proxy-IP handling, forged `X-Forwarded-For`, bounded memory | `tests/rate-limit.test.mjs` | pass |
| Upload name sanitising, content sniffing, type mismatch, executables | `tests/upload.test.mjs` | pass |
| Missing / placeholder / weak production secrets | `tests/env.test.mjs` | pass |
| Encryption: nonce uniqueness, tamper detection on every part, wrong key, versioning | `tests/crypto*.test.mjs` | pass |
| Cross-account transfer: failure at each stage never touches the source; unverifiable copies are removed; move only trashes after verification | `tests/transfer.test.mjs` | pass |
| Drive query building, scope mapping (existing) | `tests/drive-query*`, `tests/google-scopes*` | pass |

Also run: `docker compose --profile production --profile migration config -q` with dummy values — valid. `tsc` was run, but see below: it could only check syntax.

Note: the pre-existing tamper test in `tests/crypto.test.mjs` was flaky (about 1 run in 6 failed) because it altered only the final base64 character, which can change unused padding bits and leave the ciphertext identical. It now flips a real byte; 60 consecutive runs of the full suite passed.

## NOT run (and why)
| Item | Reason |
|---|---|
| `npm ci`, Prisma validate/generate, `tsc`, ESLint, `next build` | Package installation is disabled in this environment (no `node_modules`). A syntax-only pass of the TypeScript compiler found no syntax errors; type errors against real dependencies are **unknown**. |
| Docker image build | No Docker daemon available. |
| Nginx `-t` | No nginx binary and no Docker daemon. `deploy/nginx.conf` was written carefully but is **unverified**. |
| Session expiry / revocation, multi-user isolation, unauthorized API access, manipulated IDs against the real routes | Need a running app with MariaDB. A live suite is provided in `tests/integration/api.integration.mjs` (`npm run test:integration`) but has **not been executed** (all 5 tests skip without `CLOUDDOCK_TEST_URL`). These properties were checked by code review only. |
| Real Discord/Google flows, revoke, token refresh, real transfer, preview of real files | Need live credentials. |
| Multiple Google accounts at once | Logic reviewed (per-account failure isolation in `listDriveFiles`); not exercised. |

## Interpretation
The unit results show the new security logic behaves as specified. They do not show that the routes wired to it compile, that the pages render, or that Google accepts the calls. Treat everything in the second table as unverified.
