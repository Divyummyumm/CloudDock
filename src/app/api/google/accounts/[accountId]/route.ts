import { NextRequest, NextResponse } from "next/server";
import { google } from "googleapis";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { currentUser, decryptToken, validRequestOrigin } from "@/lib/security";

export const runtime = "nodejs";
const accountIdSchema = z.string().min(8).max(30);

export async function PATCH(request: NextRequest, context: { params: Promise<{ accountId: string }> }) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  if (!validRequestOrigin(request)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const { accountId } = await context.params;
  if (!accountIdSchema.safeParse(accountId).success) return NextResponse.json({ error: "Invalid account" }, { status: 400 });
  const input = z.object({ customName: z.string().trim().min(1).max(80) }).strict().safeParse(await request.json().catch(() => null));
  if (!input.success) return NextResponse.json({ error: "Invalid nickname" }, { status: 400 });
  const changed = await prisma.googleAccount.updateMany({ where: { id: accountId, userId: user.id }, data: { customName: input.data.customName } });
  if (!changed.count) return NextResponse.json({ error: "Account not found" }, { status: 404 });
  await audit(user.id, "google.account_renamed", "google_account", accountId);
  return NextResponse.json({ ok: true });
}

export async function DELETE(request: NextRequest, context: { params: Promise<{ accountId: string }> }) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  if (!validRequestOrigin(request)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const { accountId } = await context.params;
  if (!accountIdSchema.safeParse(accountId).success) return NextResponse.json({ error: "Invalid account" }, { status: 400 });
  const account = await prisma.googleAccount.findFirst({ where: { id: accountId, userId: user.id }, include: { tokens: true } });
  if (!account) return NextResponse.json({ error: "Account not found" }, { status: 404 });
  if (account.tokens) {
    try {
      const oauth = new google.auth.OAuth2(process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET);
      const token = account.tokens.encryptedRefreshToken ?? account.tokens.encryptedAccessToken;
      await oauth.revokeToken(decryptToken(token));
    } catch { /* Local credential deletion still revokes CloudNest access. */ }
  }
  await prisma.googleAccount.delete({ where: { id: account.id } });
  await audit(user.id, "google.account_disconnected", "google_account", account.id);
  return NextResponse.json({ ok: true });
}
