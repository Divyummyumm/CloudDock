import { google, drive_v3 } from "googleapis";
import { prisma } from "@/lib/prisma";
import { decryptToken, encryptToken } from "@/lib/security";
import { buildListParams, mergeResults, type OwnerFilter, type SortKey } from "@/lib/drive-query.mjs";

/**
 * `need: "full"` is for anything that writes (upload, link access). It is checked here, on the server,
 * before any call to Google, so a read-only drive can never be written to even if the UI is bypassed.
 */
export async function driveClientFor(accountId: string, userId: string, options: { need?: "read" | "full" } = {}) {
  const account = await prisma.googleAccount.findFirst({ where: { id: accountId, userId }, include: { tokens: true } });
  if (!account || !account.tokens) throw new Error("ACCOUNT_NOT_FOUND");
  if (account.connectionStatus !== "connected") throw new Error("REAUTH_REQUIRED");
  if (options.need === "full" && account.accessLevel !== "full") throw new Error("UPGRADE_REQUIRED");
  const auth = new google.auth.OAuth2(process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET);
  auth.setCredentials({
    access_token: decryptToken(account.tokens.encryptedAccessToken),
    refresh_token: account.tokens.encryptedRefreshToken ? decryptToken(account.tokens.encryptedRefreshToken) : undefined,
    expiry_date: account.tokens.tokenExpiresAt?.getTime(),
  });
  try {
    await auth.getAccessToken();
    const updated = auth.credentials;
    if (updated.access_token && updated.access_token !== decryptToken(account.tokens.encryptedAccessToken)) {
      await prisma.googleOAuthToken.update({ where: { googleAccountId: account.id }, data: { encryptedAccessToken: encryptToken(updated.access_token), ...(updated.refresh_token ? { encryptedRefreshToken: encryptToken(updated.refresh_token) } : {}), tokenExpiresAt: updated.expiry_date ? new Date(updated.expiry_date) : null } });
    }
    return { drive: google.drive({ version: "v3", auth }), account };
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    const code = (error as { response?: { data?: { error?: string } } })?.response?.data?.error ?? "";
    // Only a definite "the grant is gone" answer disables the drive; network errors and 5xx are transient and leave it connected.
    if (/invalid_grant|revoked|invalid credentials/i.test(`${message} ${code}`)) await prisma.googleAccount.update({ where: { id: account.id }, data: { connectionStatus: "reauth_required" } }).catch(() => undefined);
    throw error;
  }
}

const FILE_FIELDS = "id,name,mimeType,size,quotaBytesUsed,modifiedTime,viewedByMeTime,createdTime,webViewLink,thumbnailLink,parents,starred,trashed,shared,owners(displayName,emailAddress,photoLink),shortcutDetails(targetId,targetMimeType),capabilities(canShare)";

export type DriveQuery = { accountId?: string; folderId?: string; q?: string; mimeType?: string; owner?: OwnerFilter; pageSize?: number; pageToken?: string; view?: "all_files" | "recent" | "starred" | "shared_with_me" | "trash"; sort?: SortKey };

type ListedFile = drive_v3.Schema$File & { account: { id: string; email: string; name: string; avatar: string | null; accessLevel: string } };

export async function listDriveFiles(userId: string, query: DriveQuery) {
  const ownedAccounts = await prisma.googleAccount.findMany({ where: { userId, ...(query.accountId ? { id: query.accountId } : {}), connectionStatus: "connected" }, select: { id: true, email: true, customName: true, avatar: true, displayName: true, connectionStatus: true, accessLevel: true } });
  if (query.accountId && !ownedAccounts.some((account) => account.id === query.accountId)) throw new Error("ACCOUNT_NOT_FOUND");
  let cursor: Record<string, string | null> = {};
  if (query.pageToken) {
    try { cursor = JSON.parse(Buffer.from(query.pageToken, "base64url").toString("utf8")) as Record<string, string | null>; }
    catch { throw new Error("INVALID_PAGE_TOKEN"); }
    if (!cursor || Array.isArray(cursor) || typeof cursor !== "object" || Object.keys(cursor).some((key) => !ownedAccounts.some((account) => account.id === key)) || Object.values(cursor).some((value) => value !== null && (typeof value !== "string" || value.length > 2048))) throw new Error("INVALID_PAGE_TOKEN");
  }
  const pageSize = Math.max(1, Math.min(query.pageSize ?? 50, 100));
  const perAccount = Math.max(1, Math.floor(pageSize / Math.max(1, ownedAccounts.length)));
  const fetched = await Promise.all(ownedAccounts.map(async (account) => {
    if (Object.hasOwn(cursor, account.id) && cursor[account.id] === null) return { files: [] as ListedFile[], next: undefined, error: null };
    try {
      const { drive } = await driveClientFor(account.id, userId);
      const pageToken = cursor[account.id];
      const params = buildListParams(query);
      const result = await drive.files.list({ ...params, pageSize: perAccount, ...(pageToken ? { pageToken } : {}), fields: `nextPageToken,files(${FILE_FIELDS})`, spaces: "drive", supportsAllDrives: true, includeItemsFromAllDrives: true });
      const files = (result.data.files ?? []).map((file) => ({ ...file, account: { id: account.id, email: account.email, name: account.customName || account.displayName || account.email, avatar: account.avatar, accessLevel: account.accessLevel } }));
      return { files, next: result.data.nextPageToken, error: null };
    } catch {
      return { files: [] as ListedFile[], next: undefined, error: account.id };
    }
  }));
  const files = mergeResults(fetched.map((item) => item.files), query);
  const nextTokens: Record<string, string | null> = {};
  fetched.forEach((item, index) => {
    const id = ownedAccounts[index].id;
    if (!item.error) nextTokens[id] = item.next ?? null;
    // Keep the old position for a failed account so a retry does not repeat page one.
    else if (Object.hasOwn(cursor, id)) nextTokens[id] = cursor[id];
  });
  return { files, nextPageToken: Object.values(nextTokens).some((token) => token !== null) ? Buffer.from(JSON.stringify(nextTokens)).toString("base64url") : null, accountsWithErrors: fetched.filter((item) => item.error).map((item) => item.error), totalAccounts: ownedAccounts.length };
}

export type LinkAccess = "private" | "link" | "public";

/** Turns a Google API failure into something the person can act on. */
export function driveFailure(error: unknown): { status: number; code: string; message: string } {
  const err = error as { code?: number | string; response?: { status?: number; data?: { error?: { errors?: { reason?: string }[]; message?: string } } }; errors?: { reason?: string }[]; message?: string };
  const status = Number(err?.response?.status ?? err?.code) || 500;
  const reasons = [...(err?.errors ?? []), ...(err?.response?.data?.error?.errors ?? [])].map((item) => item.reason ?? "");
  const text = `${err?.message ?? ""} ${err?.response?.data?.error?.message ?? ""}`;
  if (err?.message === "ACCOUNT_NOT_FOUND") return { status: 404, code: "account_not_found", message: "Account not found" };
  if (err?.message === "REAUTH_REQUIRED") return { status: 409, code: "reauth", message: "This drive needs to be reconnected." };
  if (err?.message === "UPGRADE_REQUIRED") return { status: 403, code: "upgrade", message: "This drive is read-only. Turn on upload & sharing for it in Settings first." };
  if (reasons.includes("insufficientPermissions") || /insufficient (authentication )?scopes?/i.test(text) || reasons.includes("ACCESS_TOKEN_SCOPE_INSUFFICIENT"))
    return { status: 403, code: "reconnect", message: "Turn on upload & sharing for this drive in Settings (Google needs your approval again)." };
  if (reasons.includes("storageQuotaExceeded")) return { status: 507, code: "quota", message: "That drive is out of storage space." };
  if (reasons.includes("cannotModifyInheritedPermission") || reasons.includes("sharingRateLimitExceeded") || status === 403)
    return { status: 403, code: "forbidden", message: "Google didn’t allow this. You may not own the file, or your Google account’s sharing policy blocks it." };
  if (status === 404) return { status: 404, code: "not_found", message: "File is unavailable" };
  return { status: 502, code: "google", message: "Google Drive couldn’t finish that. Try again." };
}

export async function readLinkAccess(drive: drive_v3.Drive, fileId: string) {
  const file = await drive.files.get({ fileId, fields: "id,name,webViewLink,capabilities(canShare)", supportsAllDrives: true });
  let anyone: drive_v3.Schema$Permission | undefined;
  let known = true;
  try {
    const list = await drive.permissions.list({ fileId, fields: "permissions(id,type,role,allowFileDiscovery)", supportsAllDrives: true });
    anyone = list.data.permissions?.find((permission) => permission.type === "anyone");
  } catch {
    // Non-owners cannot always list permissions. That is "unknown", not "private" and never "open":
    // the caller is told so (`known: false`) and must not present the link state as fact.
    known = false;
  }
  const access: LinkAccess = !anyone ? "private" : anyone.allowFileDiscovery ? "public" : "link";
  return { access, known, role: anyone?.role ?? null, link: file.data.webViewLink ?? null, canShare: file.data.capabilities?.canShare !== false, name: file.data.name ?? "" };
}

export async function writeLinkAccess(drive: drive_v3.Drive, fileId: string, access: LinkAccess) {
  const list = await drive.permissions.list({ fileId, fields: "permissions(id,type,role,allowFileDiscovery)", supportsAllDrives: true });
  const anyone = list.data.permissions?.find((permission) => permission.type === "anyone");
  if (access === "private") {
    if (anyone?.id) await drive.permissions.delete({ fileId, permissionId: anyone.id, supportsAllDrives: true });
    return;
  }
  const discoverable = access === "public";
  if (!anyone) {
    await drive.permissions.create({ fileId, requestBody: { type: "anyone", role: "reader", allowFileDiscovery: discoverable }, supportsAllDrives: true });
    return;
  }
  if (Boolean(anyone.allowFileDiscovery) === discoverable) return;
  try {
    await drive.permissions.update({ fileId, permissionId: anyone.id!, requestBody: { role: anyone.role ?? "reader", allowFileDiscovery: discoverable }, supportsAllDrives: true });
  } catch {
    // Some Drive types reject in-place changes; replace the link permission instead, keeping its role.
    await drive.permissions.delete({ fileId, permissionId: anyone.id!, supportsAllDrives: true });
    await drive.permissions.create({ fileId, requestBody: { type: "anyone", role: anyone.role ?? "reader", allowFileDiscovery: discoverable }, supportsAllDrives: true });
  }
}
