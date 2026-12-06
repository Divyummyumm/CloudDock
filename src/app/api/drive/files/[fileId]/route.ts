import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { currentUser, validRequestOrigin } from "@/lib/security";
import { driveClientFor, driveFailure } from "@/lib/drive";
import { rateLimited, userRateLimited } from "@/lib/rate-limit";
import { FOLDER } from "@/lib/drive-formats.mjs";
import { sanitizeFileName } from "@/lib/upload-core.mjs";

export const runtime = "nodejs";
const idSchema = z.string().min(1).max(200).regex(/^[A-Za-z0-9_-]+$/);
const accountSchema = z.string().min(8).max(30);
const paramsSchema = z.object({ fileId: idSchema, accountId: accountSchema });
const NO_STORE = { "Cache-Control": "private, no-store" };
const DETAIL_FIELDS = "id,name,mimeType,size,modifiedTime,createdTime,webViewLink,thumbnailLink,parents,starred,trashed,shared,owners(displayName,emailAddress),capabilities(canRename,canTrash,canDelete,canUntrash,canMoveItemWithinDrive,canCopy,canDownload,canShare)";

const patchSchema = z.discriminatedUnion("action", [
  z.object({ accountId: accountSchema, action: z.literal("rename"), name: z.string().trim().min(1).max(255) }).strict(),
  z.object({ accountId: accountSchema, action: z.enum(["star", "unstar", "trash", "restore"]) }).strict(),
  z.object({ accountId: accountSchema, action: z.literal("move"), destinationFolderId: idSchema.or(z.literal("root")) }).strict(),
]);

export async function GET(request: NextRequest, context: { params: Promise<{ fileId: string }> }) {
  if (rateLimited(request, "drive-file", 90)) return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  const { fileId } = await context.params;
  const parsed = paramsSchema.safeParse({ fileId, accountId: request.nextUrl.searchParams.get("accountId") });
  if (!parsed.success) return NextResponse.json({ error: "Invalid file reference" }, { status: 400 });
  try {
    const { drive } = await driveClientFor(parsed.data.accountId, user.id);
    const result = await drive.files.get({ fileId: parsed.data.fileId, fields: DETAIL_FIELDS, supportsAllDrives: true });
    return NextResponse.json({ file: result.data }, { headers: NO_STORE });
  } catch (error) {
    if (error instanceof Error && error.message === "ACCOUNT_NOT_FOUND") return NextResponse.json({ error: "Account not found" }, { status: 404 });
    return NextResponse.json({ error: "File is unavailable" }, { status: 404 });
  }
}

/** Rename, star, unstar, trash, restore or move one file. Needs a drive with upload & sharing turned on. */
export async function PATCH(request: NextRequest, context: { params: Promise<{ fileId: string }> }) {
  if (!validRequestOrigin(request)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (rateLimited(request, "drive-file-write", 120)) return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  if (userRateLimited(user.id, "drive-file-write-user", 120)) return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  const { fileId } = await context.params;
  const body = patchSchema.safeParse(await request.json().catch(() => null));
  if (!body.success || !idSchema.safeParse(fileId).success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const input = body.data;
  try {
    const { drive } = await driveClientFor(input.accountId, user.id, { need: "full" });
    let metadata: Record<string, string | number | boolean | null> = {};
    if (input.action === "rename") {
      const name = sanitizeFileName(input.name);
      await drive.files.update({ fileId, requestBody: { name }, fields: "id", supportsAllDrives: true });
      metadata = { name };
    } else if (input.action === "star" || input.action === "unstar") {
      await drive.files.update({ fileId, requestBody: { starred: input.action === "star" }, fields: "id", supportsAllDrives: true });
    } else if (input.action === "trash" || input.action === "restore") {
      await drive.files.update({ fileId, requestBody: { trashed: input.action === "trash" }, fields: "id", supportsAllDrives: true });
    } else if (input.action === "move") {
      // Both ends are checked against Google before anything changes: the file's current parents and the target folder.
      const [current, target] = await Promise.all([
        drive.files.get({ fileId, fields: "id,parents,mimeType", supportsAllDrives: true }),
        drive.files.get({ fileId: input.destinationFolderId, fields: "id,mimeType,trashed,capabilities(canAddChildren)", supportsAllDrives: true }),
      ]);
      if (target.data.mimeType !== FOLDER || target.data.trashed || target.data.capabilities?.canAddChildren === false) return NextResponse.json({ error: "That isn’t a folder you can move files into.", code: "destination_invalid" }, { status: 400, headers: NO_STORE });
      if (target.data.id === fileId) return NextResponse.json({ error: "A folder can’t be moved into itself.", code: "destination_invalid" }, { status: 400, headers: NO_STORE });
      await drive.files.update({ fileId, addParents: target.data.id!, removeParents: (current.data.parents ?? []).join(",") || undefined, fields: "id", supportsAllDrives: true });
      metadata = { to: target.data.id ?? null };
    }
    const file = (await drive.files.get({ fileId, fields: DETAIL_FIELDS, supportsAllDrives: true })).data;
    await audit(user.id, `file.${{ rename: "renamed", star: "starred", unstar: "unstarred", trash: "trashed", restore: "restored", move: "moved" }[input.action]}`, "drive_file", fileId, { accountId: input.accountId, ...metadata }).catch(() => undefined);
    return NextResponse.json({ file }, { headers: NO_STORE });
  } catch (error) {
    const failure = driveFailure(error);
    return NextResponse.json({ error: failure.message, code: failure.code }, { status: failure.status, headers: NO_STORE });
  }
}

/** Permanent deletion. Only a file that is already in the trash can be deleted, and the caller must confirm it explicitly. */
export async function DELETE(request: NextRequest, context: { params: Promise<{ fileId: string }> }) {
  if (!validRequestOrigin(request)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (rateLimited(request, "drive-file-delete", 60)) return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  const { fileId } = await context.params;
  const parsed = paramsSchema.safeParse({ fileId, accountId: request.nextUrl.searchParams.get("accountId") });
  if (!parsed.success || request.nextUrl.searchParams.get("confirm") !== "permanent") return NextResponse.json({ error: "Invalid request" }, { status: 400, headers: NO_STORE });
  try {
    const { drive } = await driveClientFor(parsed.data.accountId, user.id, { need: "full" });
    const current = (await drive.files.get({ fileId, fields: "id,trashed,capabilities(canDelete)", supportsAllDrives: true })).data;
    if (!current.trashed) return NextResponse.json({ error: "Move the file to the trash first.", code: "not_trashed" }, { status: 409, headers: NO_STORE });
    if (current.capabilities?.canDelete === false) return NextResponse.json({ error: "Google doesn’t allow you to delete this file.", code: "forbidden" }, { status: 403, headers: NO_STORE });
    await drive.files.delete({ fileId, supportsAllDrives: true });
    await audit(user.id, "file.deleted_permanently", "drive_file", fileId, { accountId: parsed.data.accountId }).catch(() => undefined);
    return NextResponse.json({ ok: true }, { headers: NO_STORE });
  } catch (error) {
    const failure = driveFailure(error);
    return NextResponse.json({ error: failure.message, code: failure.code }, { status: failure.status, headers: NO_STORE });
  }
}
