import { Readable } from "node:stream";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { userWithFeature } from "@/lib/security";
import { driveClientFor } from "@/lib/drive";
import { rateLimited } from "@/lib/rate-limit";
import { contentDisposition, previewPlan } from "@/lib/drive-formats.mjs";

export const runtime = "nodejs";
const paramsSchema = z.object({ fileId: z.string().min(1).max(200).regex(/^[A-Za-z0-9_-]+$/), accountId: z.string().min(8).max(30) });

/**
 * Inline preview for a short allow-list of content types (images, PDF, plain text) and for Docs/Sheets/Slides/Drawings,
 * which are rendered as PDF. The response is sandboxed with its own CSP, so even unexpected content cannot run script.
 * Previewing exposes file content, so it follows the same per-person switch as downloads.
 */
export async function GET(request: NextRequest, context: { params: Promise<{ fileId: string }> }) {
  if (rateLimited(request, "drive-preview", 120)) return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  const { user, allowed } = await userWithFeature("download");
  if (!user) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  if (!allowed) return NextResponse.json({ error: "An administrator turned off downloads for your account." }, { status: 403 });
  const { fileId } = await context.params;
  const parsed = paramsSchema.safeParse({ fileId, accountId: request.nextUrl.searchParams.get("accountId") });
  if (!parsed.success) return NextResponse.json({ error: "Invalid file reference" }, { status: 400 });
  try {
    const { drive } = await driveClientFor(parsed.data.accountId, user.id);
    const metadata = (await drive.files.get({ fileId, fields: "id,name,mimeType,size,trashed,capabilities(canDownload)", supportsAllDrives: true })).data;
    const plan = metadata.mimeType ? previewPlan(metadata.mimeType) : null;
    if (!plan) return NextResponse.json({ error: "No preview for this type of file", code: "no_preview" }, { status: 415 });
    if (metadata.capabilities?.canDownload === false) return NextResponse.json({ error: "Google doesn’t allow this file to be viewed here." }, { status: 403 });
    const result = plan.kind === "export"
      ? await drive.files.export({ fileId, mimeType: plan.exportMime }, { responseType: "stream" })
      : await drive.files.get({ fileId, alt: "media", supportsAllDrives: true }, { responseType: "stream" });
    const body = Readable.toWeb(result.data as unknown as Readable) as ReadableStream<Uint8Array>;
    return new Response(body, { headers: {
      "Content-Type": plan.contentType,
      "Content-Disposition": contentDisposition("inline", metadata.name ?? "preview"),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      // A full sandbox would stop browsers' built-in PDF viewer, so PDFs get a no-embedding policy instead (a PDF cannot run page script in our origin).
      "Content-Security-Policy": plan.contentType === "application/pdf" ? "frame-ancestors 'none'" : "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; sandbox",
    } });
  } catch (error) {
    if (error instanceof Error && error.message === "ACCOUNT_NOT_FOUND") return NextResponse.json({ error: "Account not found" }, { status: 404 });
    return NextResponse.json({ error: "File is unavailable" }, { status: 404 });
  }
}
