# API documentation

All routes are under `/api`, JSON in/out, authenticated by the HttpOnly session cookie. State-changing requests must carry an `Origin` header equal to `APP_URL` (browsers add it automatically); otherwise they return 403. Errors are `{ "error": string, "code"?: string }`. Rate-limited requests return 429. `accountId` is CloudDock’s ID for a connected Google account and must belong to the signed-in user, otherwise the answer is 404. "Full drive" = a drive with upload & sharing turned on.

## Auth
| Route | Notes |
|---|---|
| `GET /auth/discord`, `GET /auth/discord/callback` | Discord sign-in (state cookie `clouddock_oauth_discord`) |
| `GET /auth/google?level=read\|full&account=<id>`, `GET /auth/google/callback` | Connect a drive (state cookie `clouddock_oauth_google`, bound to the user) |
| `GET /auth/me` | Current user or `{ user: null }` |
| `POST /auth/logout` | |
| `GET /auth/sessions`, `DELETE /auth/sessions` `{ preserveCurrent?: boolean }` | List / revoke sessions |

## Google accounts
| Route | Notes |
|---|---|
| `GET /google/accounts` | Never includes tokens |
| `PATCH /google/accounts/{id}` `{ customName }` · `DELETE /google/accounts/{id}` | Rename · disconnect (revokes at Google) |
| `POST /google/accounts/{id}/access` `{ level: "read" }` | Drop to view-only |
| `POST /google/accounts/rotate-tokens` | Re-encrypt the caller’s tokens (needs `TOKEN_ENCRYPTION_KEY_PREVIOUS`) |

## Drive
| Route | Notes |
|---|---|
| `GET /drive/files` | Query: `accountId, folderId, q, mimeType, owner, pageSize≤100, pageToken, view, sort`. `owner=me` lists what you own, `owner=others` what others own (top level: `sharedWithMe`; inside a folder: not owned by you). `mimeType=@documents` matches Docs, PDF, Word/OpenDocument/RTF and text. Response: `{ files, nextPageToken, accountsWithErrors, totalAccounts }`. A failing drive is reported in `accountsWithErrors` and doesn’t block the others |
| `POST /drive/files` | **Full drive + `upload` feature.** Creates a folder. Body `{ accountId, name, parentId?, reuseExisting? }` (`parentId` omitted = top level). `reuseExisting` returns an existing same-named folder in that parent instead of making a duplicate (used by folder uploads). Returns `{ file, existing }` |
| `GET /drive/search` | Same handler as `/drive/files` |
| `GET /drive/storage` | Per-drive quota |
| `GET /drive/files/{fileId}?accountId=` | Metadata incl. capabilities |
| `PATCH /drive/files/{fileId}` | **Full drive.** Body `{ accountId, action: "rename", name }`, `{ accountId, action: "star"\|"unstar"\|"trash"\|"restore" }`, or `{ accountId, action: "move", destinationFolderId }`. Returns `{ file }` |
| `DELETE /drive/files/{fileId}?accountId=&confirm=permanent` | **Full drive.** Only for files already in the trash (else 409 `not_trashed`) |
| `POST /drive/files/{fileId}/copy` `{ accountId, name?, destinationFolderId? }` | **Full drive.** Same-drive copy; folders refused |
| `GET /drive/files/{fileId}/download?accountId=&format=` | Needs `download` feature. `format` (pdf default, docx, xlsx, pptx, txt, csv, png) applies only to Google-native files; unsupported → 400 `format` |
| `GET /drive/files/{fileId}/preview?accountId=` | Needs `download` feature. Inline for PNG/JPEG/GIF/WebP/PDF/text; Docs/Sheets/Slides/Drawings as PDF; others 415 `no_preview` |
| `GET\|PUT /drive/files/{fileId}/share` | Link access `private\|link\|public`. Response includes `known: false` when Google wouldn’t reveal permissions. PUT needs a full drive and the `share` feature |
| `POST /drive/upload?accountId=&folderId=&name=` | Raw body, `Content-Type` = file type. Full drive + `upload` feature. 413 too large, 415 `rejected` (type/content mismatch or executable) |
| `POST /drive/transfer` | Body `{ fromAccountId, toAccountId, fileId, destinationFolderId?, mode: "copy"\|"move" }`, two different drives. Destination must be a full drive; `move` also needs a full source. Success 201 `{ file, verification: "md5"\|"size"\|"converted", sourceDisposition: "kept"\|"trashed", warning? }`. Errors: `source_unavailable, source_forbidden, source_trashed, destination_unavailable, destination_forbidden, destination_invalid, unsupported (folders, shortcuts, forms…), too_large, move_not_allowed, transfer_failed, verification_failed`. The source is changed only after verification, and only for `move` (moved to trash, not deleted) |
| `GET /drive/activity?fileId=&cursor=&limit≤100` | The caller’s own file activity: `{ activity: [{ id, action, resourceId, metadata, createdAt }], nextCursor }` |

## Admin (Discord IDs in `DISCORD_ADMIN_USER_IDS` only)
`GET /admin/overview` · `PUT /admin/settings` `{ signupsOpen }` · `PATCH /admin/users/{id}` `{ status }` or `{ features }` · `DELETE /admin/users/{id}`.

## Not implemented
Folder copy, transfer of folders/shortcuts, byte-range (seekable) video/audio preview, persistent metadata cache, bulk operations.
