import { NextRequest, NextResponse } from "next/server";
import { google } from "googleapis";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { rateLimited } from "@/lib/rate-limit";
import { currentUser, decryptToken, validRequestOrigin } from "@/lib/security";

export const runtime = "nodejs";

/**
 * Drops a drive back to read-only. The old credential (which may hold full access) is revoked at Google
 * and deleted here first; the browser then asks Google for a fresh read-only grant.
 */
export async function POST(request: NextRequest, context: { params: Promise<{ accountId: string }> }) {
  if (!validRequestOrigin(request)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (rateLimited(request, "google-access-change", 10)) return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  const { accountId } = await context.params;
  const body = z.object({ level: z.literal("read") }).strict().safeParse(await request.json().catch(() => null));
  if (!z.string().min(8).max(30).safeParse(accountId).success || !body.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const account = await prisma.googleAccount.findFirst({ where: { id: accountId, userId: user.id }, include: { tokens: true } });
  if (!account) return NextResponse.json({ error: "Account not found" }, { status: 404 });
  let revoked = false;
  if (account.tokens) {
    try {
      const oauth = new google.auth.OAuth2(process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET);
      await oauth.revokeToken(decryptToken(account.tokens.encryptedRefreshToken ?? account.tokens.encryptedAccessToken));
      revoked = true;
    } catch { /* The local copy is deleted below either way, so CloudNest can no longer use it. */ }
  }
  await prisma.$transaction([
    prisma.googleOAuthToken.deleteMany({ where: { googleAccountId: account.id } }),
    prisma.googleAccount.update({ where: { id: account.id }, data: { accessLevel: "read", connectionStatus: "reauth_required" } }),
  ]);
  await audit(user.id, "google.access_reduced", "google_account", account.id, { revoked });
  return NextResponse.json({ ok: true });
}
