import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { currentUser, validRequestOrigin } from "@/lib/security";
import { driveClientFor, driveFailure } from "@/lib/drive";
import { rateLimited } from "@/lib/rate-limit";
import { FOLDER } from "@/lib/drive-formats.mjs";
import { sanitizeFileName } from "@/lib/upload-core.mjs";

export const runtime = "nodejs";
const idSchema = z.string().min(1).max(200).regex(/^[A-Za-z0-9_-]+$/);
const bodySchema = z.object({ accountId: z.string().min(8).max(30), name: z.string().trim().min(1).max(255).optional(), destinationFolderId: idSchema.optional() }).strict();
const NO_STORE = { "Cache-Control": "private, no-store" };

/** Copies a file inside one drive. Folders can’t be copied (Google’s API has no folder copy). */
export async function POST(request: NextRequest, context: { params: Promise<{ fileId: string }> }) {
  if (!validRequestOrigin(request)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (rateLimited(request, "drive-file-copy", 30)) return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  const { fileId } = await context.params;
  const body = bodySchema.safeParse(await request.json().catch(() => null));
  if (!body.success || !idSchema.safeParse(fileId).success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  try {
    const { drive } = await driveClientFor(body.data.accountId, user.id, { need: "full" });
    const source = (await drive.files.get({ fileId, fields: "id,name,mimeType,trashed,capabilities(canCopy)", supportsAllDrives: true })).data;
    if (source.mimeType === FOLDER) return NextResponse.json({ error: "Folders can’t be copied.", code: "unsupported" }, { status: 400, headers: NO_STORE });
    if (source.trashed || source.capabilities?.canCopy === false) return NextResponse.json({ error: "Google doesn’t allow this file to be copied.", code: "forbidden" }, { status: 403, headers: NO_STORE });
    const copy = (await drive.files.copy({
      fileId,
      requestBody: { name: sanitizeFileName(body.data.name ?? `Copy of ${source.name ?? "file"}`), ...(body.data.destinationFolderId ? { parents: [body.data.destinationFolderId] } : {}) },
      fields: "id,name,mimeType,size,webViewLink,parents",
      supportsAllDrives: true,
    })).data;
    await audit(user.id, "file.copied", "drive_file", fileId, { accountId: body.data.accountId, copyId: copy.id ?? null }).catch(() => undefined);
    return NextResponse.json({ file: copy }, { status: 201, headers: NO_STORE });
  } catch (error) {
    const failure = driveFailure(error);
    return NextResponse.json({ error: failure.message, code: failure.code }, { status: failure.status, headers: NO_STORE });
  }
}
