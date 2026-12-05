import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { currentUser, validRequestOrigin } from "@/lib/security";
import { driveClientFor, driveFailure } from "@/lib/drive";
import { rateLimited, userRateLimited } from "@/lib/rate-limit";
import { transferFile, TransferError } from "@/lib/transfer-core.mjs";

export const runtime = "nodejs";
export const maxDuration = 300;
const MAX_BYTES = Math.max(1, Number(process.env.UPLOAD_MAX_MB) || 2048) * 1024 * 1024;
const idSchema = z.string().min(1).max(200).regex(/^[A-Za-z0-9_-]+$/);
const accountSchema = z.string().min(8).max(30);
const bodySchema = z.object({
  fromAccountId: accountSchema, toAccountId: accountSchema, fileId: idSchema,
  destinationFolderId: idSchema.optional(),
  // A move removes the file from the source, so it has to be asked for in so many words.
  mode: z.enum(["copy", "move"]),
}).strict().refine((value) => value.fromAccountId !== value.toAccountId, { message: "Choose two different drives" });
const NO_STORE = { "Cache-Control": "private, no-store" };

const STATUS: Record<string, number> = {
  source_unavailable: 404, source_forbidden: 403, source_trashed: 409, destination_unavailable: 404, destination_forbidden: 403, destination_invalid: 400,
  unsupported: 400, too_large: 413, move_not_allowed: 403, transfer_failed: 502, verification_failed: 502,
};

/**
 * Copies (or moves) a file from one of the signed-in person's drives to another.
 * Both drives are looked up by { id, userId } before anything happens, so IDs belonging to someone else are indistinguishable
 * from missing ones. Moving needs upload & sharing on both drives; copying needs it on the destination only.
 */
export async function POST(request: NextRequest) {
  if (!validRequestOrigin(request)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (rateLimited(request, "drive-transfer", 20)) return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  if (userRateLimited(user.id, "drive-transfer-user", 20)) return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  const body = bodySchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const { fromAccountId, toAccountId, fileId, destinationFolderId, mode } = body.data;
  try {
    const [from, to] = await Promise.all([
      driveClientFor(fromAccountId, user.id, mode === "move" ? { need: "full" } : {}),
      driveClientFor(toAccountId, user.id, { need: "full" }),
    ]);
    const result = await transferFile({ source: from.drive, destination: to.drive, fileId, destinationFolderId, move: mode === "move", maxBytes: MAX_BYTES });
    await audit(user.id, mode === "move" ? "file.transfer_moved" : "file.transfer_copied", "drive_file", fileId, { fromAccountId, toAccountId, newFileId: result.file.id ?? null, verified: result.verification, source: result.sourceDisposition }).catch(() => undefined);
    return NextResponse.json(result, { status: 201, headers: NO_STORE });
  } catch (error) {
    if (error instanceof TransferError) {
      await audit(user.id, "file.transfer_failed", "drive_file", fileId, { fromAccountId, toAccountId, reason: error.code }).catch(() => undefined);
      return NextResponse.json({ error: error.message, code: error.code }, { status: STATUS[error.code] ?? 502, headers: NO_STORE });
    }
    const failure = driveFailure(error);
    return NextResponse.json({ error: failure.message, code: failure.code }, { status: failure.status, headers: NO_STORE });
  }
}
