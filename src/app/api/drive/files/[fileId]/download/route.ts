import { Readable } from "node:stream";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { userWithFeature } from "@/lib/security";
import { driveClientFor } from "@/lib/drive";
import { rateLimited, userRateLimited } from "@/lib/rate-limit";
import { contentDisposition, exportTarget, FOLDER, GOOGLE_PREFIX } from "@/lib/drive-formats.mjs";

export const runtime = "nodejs";
const paramsSchema = z.object({ fileId: z.string().min(1).max(200).regex(/^[A-Za-z0-9_-]+$/), accountId: z.string().min(8).max(30), format: z.enum(["pdf", "docx", "xlsx", "pptx", "txt", "csv", "png"]).optional() });

export async function GET(request: NextRequest, context: { params: Promise<{ fileId: string }> }) {
  if (rateLimited(request, "drive-download", 20)) return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  const { user, allowed } = await userWithFeature("download");
  if (!user) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  if (!allowed) return NextResponse.json({ error: "An administrator turned off downloads for your account." }, { status: 403 });
  if (userRateLimited(user.id, "drive-download-user", 40)) return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  const { fileId } = await context.params;
  const parsed = paramsSchema.safeParse({ fileId, accountId: request.nextUrl.searchParams.get("accountId"), format: request.nextUrl.searchParams.get("format") ?? undefined });
  if (!parsed.success) return NextResponse.json({ error: "Invalid file reference" }, { status: 400 });
  try {
    const { drive } = await driveClientFor(parsed.data.accountId, user.id);
    const metadata = (await drive.files.get({ fileId, fields: "id,name,mimeType,size,capabilities(canDownload)", supportsAllDrives: true })).data;
    if (!metadata.mimeType || metadata.mimeType === FOLDER) return NextResponse.json({ error: "This item cannot be downloaded" }, { status: 400 });
    if (metadata.capabilities?.canDownload === false) return NextResponse.json({ error: "Google doesn’t allow this file to be downloaded." }, { status: 403 });
    const native = metadata.mimeType.startsWith(GOOGLE_PREFIX);
    const target = native ? exportTarget(metadata.mimeType, parsed.data.format ?? "pdf") : null;
    if (native && !target) return NextResponse.json({ error: "That format isn’t available for this file.", code: "format" }, { status: 400 });
    const result = target
      ? await drive.files.export({ fileId, mimeType: target.mime }, { responseType: "stream" })
      : await drive.files.get({ fileId, alt: "media", supportsAllDrives: true }, { responseType: "stream" });
    const webStream = Readable.toWeb(result.data as unknown as Readable) as ReadableStream<Uint8Array>;
    const name = `${metadata.name || "download"}${target ? target.ext : ""}`;
    // Whatever the stored type says, the file is only ever offered as a download and sandboxed, never rendered in our origin.
    return new Response(webStream, { headers: { "Content-Type": target?.mime ?? "application/octet-stream", "Content-Disposition": contentDisposition("attachment", name), "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox" } });
  } catch (error) {
    if (error instanceof Error && error.message === "ACCOUNT_NOT_FOUND") return NextResponse.json({ error: "Account not found" }, { status: 404 });
    return NextResponse.json({ error: "File is unavailable" }, { status: 404 });
  }
}
