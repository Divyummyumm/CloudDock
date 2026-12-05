import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { driveClientFor, driveFailure, readLinkAccess, writeLinkAccess } from "@/lib/drive";
import { rateLimited } from "@/lib/rate-limit";
import { currentUser, userWithFeature, validRequestOrigin } from "@/lib/security";

export const runtime = "nodejs";
const idSchema = z.object({ fileId: z.string().min(1).max(200), accountId: z.string().min(8).max(30) });
const bodySchema = z.object({ accountId: z.string().min(8).max(30), access: z.enum(["private", "link", "public"]) }).strict();
const NO_STORE = { "Cache-Control": "private, no-store" };

export async function GET(request: NextRequest, context: { params: Promise<{ fileId: string }> }) {
  if (rateLimited(request, "drive-share-read", 90)) return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  const { fileId } = await context.params;
  const parsed = idSchema.safeParse({ fileId, accountId: request.nextUrl.searchParams.get("accountId") });
  if (!parsed.success) return NextResponse.json({ error: "Invalid file reference" }, { status: 400 });
  try {
    const { drive } = await driveClientFor(parsed.data.accountId, user.id);
    return NextResponse.json({ ...(await readLinkAccess(drive, parsed.data.fileId)), canChange: user.features.share }, { headers: NO_STORE });
  } catch (error) {
    const failure = driveFailure(error);
    return NextResponse.json({ error: failure.message, code: failure.code }, { status: failure.status, headers: NO_STORE });
  }
}

export async function PUT(request: NextRequest, context: { params: Promise<{ fileId: string }> }) {
  if (!validRequestOrigin(request)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (rateLimited(request, "drive-share-write", 30)) return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  const { user, allowed } = await userWithFeature("share");
  if (!user) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  if (!allowed) return NextResponse.json({ error: "An administrator turned off sharing for your account.", code: "feature_off" }, { status: 403 });
  const { fileId } = await context.params;
  const body = bodySchema.safeParse(await request.json().catch(() => null));
  if (!body.success || !idSchema.shape.fileId.safeParse(fileId).success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  try {
    const { drive } = await driveClientFor(body.data.accountId, user.id, { need: "full" });
    await writeLinkAccess(drive, fileId, body.data.access);
    const state = await readLinkAccess(drive, fileId);
    await audit(user.id, "file.link_access_changed", "drive_file", fileId, { access: state.access, accountId: body.data.accountId }).catch(() => undefined);
    return NextResponse.json({ ...state, canChange: true }, { headers: NO_STORE });
  } catch (error) {
    const failure = driveFailure(error);
    return NextResponse.json({ error: failure.message, code: failure.code }, { status: failure.status, headers: NO_STORE });
  }
}
