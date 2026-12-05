import { Readable, Transform } from "node:stream";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { driveClientFor, driveFailure } from "@/lib/drive";
import { rateLimited, userRateLimited } from "@/lib/rate-limit";
import { userWithFeature, validRequestOrigin } from "@/lib/security";
import { checkUploadHead, sanitizeFileName } from "@/lib/upload-core.mjs";

export const runtime = "nodejs";
const MAX_BYTES = Math.max(1, Number(process.env.UPLOAD_MAX_MB) || 2048) * 1024 * 1024;
const HEAD_BYTES = 16;
const querySchema = z.object({ accountId: z.string().min(8).max(30), folderId: z.string().min(1).max(200).optional(), name: z.string().trim().min(1).max(255) }).strict();
const NO_STORE = { "Cache-Control": "no-store" };

async function* withHead(head: Uint8Array[], reader: ReadableStreamDefaultReader<Uint8Array>) {
  for (const chunk of head) yield chunk;
  while (true) {
    const { done, value } = await reader.read();
    if (done) return;
    yield value;
  }
}

/**
 * The browser sends the raw file as the request body; it is streamed to Google without being held in memory
 * or written to disk (so there are no temporary files to clean up). The first bytes are inspected before
 * anything is sent: the declared type must agree with the content and executables are refused.
 */
export async function POST(request: NextRequest) {
  if (!validRequestOrigin(request)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (rateLimited(request, "drive-upload", 60)) return NextResponse.json({ error: "Too many uploads. Wait a minute, then try again." }, { status: 429 });
  const { user, allowed } = await userWithFeature("upload");
  if (!user) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  if (!allowed) return NextResponse.json({ error: "An administrator turned off uploads for your account.", code: "feature_off" }, { status: 403 });
  if (userRateLimited(user.id, "drive-upload-user", 120)) return NextResponse.json({ error: "Too many uploads. Wait a minute, then try again." }, { status: 429 });
  const parsed = querySchema.safeParse(Object.fromEntries(request.nextUrl.searchParams));
  if (!parsed.success) return NextResponse.json({ error: "Invalid upload" }, { status: 400 });
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_BYTES) return NextResponse.json({ error: `Files can be up to ${Math.round(MAX_BYTES / 1024 / 1024)} MB.` }, { status: 413 });

  const name = sanitizeFileName(parsed.data.name);
  let received = 0;
  const limiter = new Transform({ transform(chunk: Buffer, _encoding, done) { received += chunk.length; done(received > MAX_BYTES ? new Error("TOO_LARGE") : null, chunk); } });
  try {
    const { drive } = await driveClientFor(parsed.data.accountId, user.id, { need: "full" });

    // Read just enough to identify the content, then replay it in front of the rest of the stream.
    const reader = request.body?.getReader();
    const headChunks: Uint8Array[] = [];
    let headLength = 0;
    while (reader && headLength < HEAD_BYTES) {
      const { done, value } = await reader.read();
      if (done) break;
      headChunks.push(value);
      headLength += value.length;
    }
    const head = Buffer.concat(headChunks.map((chunk) => Buffer.from(chunk))).subarray(0, HEAD_BYTES);
    const verdict = checkUploadHead(request.headers.get("content-type"), head, { blockExecutables: process.env.UPLOAD_BLOCK_EXECUTABLES !== "false" });
    if (!verdict.ok) {
      await reader?.cancel().catch(() => undefined);
      await audit(user.id, "file.upload_rejected", "drive_file", undefined, { accountId: parsed.data.accountId, reason: verdict.reason }).catch(() => undefined);
      const message = verdict.reason === "executable" ? "Executable files can’t be uploaded." : verdict.reason === "mismatch" ? "The file’s content doesn’t match its type." : "Unsupported file type.";
      return NextResponse.json({ error: message, code: "rejected" }, { status: 415, headers: NO_STORE });
    }

    // An empty file arrives without a body stream; Drive still accepts it.
    const source = reader ? Readable.from(withHead(headChunks, reader)) : Readable.from([Buffer.alloc(0)]);
    source.on("error", (error) => limiter.destroy(error));
    const created = await drive.files.create({
      requestBody: { name, ...(parsed.data.folderId ? { parents: [parsed.data.folderId] } : {}) },
      media: { mimeType: verdict.mimeType, body: source.pipe(limiter) },
      fields: "id,name,mimeType,size,webViewLink,parents",
      supportsAllDrives: true,
    });
    await audit(user.id, "file.uploaded", "drive_file", created.data.id ?? undefined, { accountId: parsed.data.accountId, bytes: received }).catch(() => undefined);
    return NextResponse.json({ file: created.data }, { status: 201, headers: NO_STORE });
  } catch (error) {
    if (error instanceof Error && error.message === "TOO_LARGE") return NextResponse.json({ error: "That file is too large." }, { status: 413, headers: NO_STORE });
    const failure = driveFailure(error);
    return NextResponse.json({ error: failure.message, code: failure.code }, { status: failure.status, headers: NO_STORE });
  }
}
