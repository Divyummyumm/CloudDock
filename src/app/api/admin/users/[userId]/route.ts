import { NextRequest, NextResponse } from "next/server";
import { google } from "googleapis";
import { z } from "zod";
import { requireAdmin } from "@/lib/admin";
import { audit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { rateLimited } from "@/lib/rate-limit";
import { decryptToken, FEATURES, forgetUserSessions, isDiscordAdmin, resolveFeatures, validRequestOrigin } from "@/lib/security";

export const runtime = "nodejs";
const idSchema = z.string().min(8).max(30);
const patchSchema = z.union([
  z.object({ status: z.enum(["active", "blocked"]) }).strict(),
  z.object({ features: z.object(Object.fromEntries(FEATURES.map((name) => [name, z.boolean().optional()]))).strict() }).strict(),
]);

async function guard(request: NextRequest, context: { params: Promise<{ userId: string }> }) {
  if (!validRequestOrigin(request)) return { error: NextResponse.json({ error: "Forbidden" }, { status: 403 }) } as const;
  if (rateLimited(request, "admin-user-change", 60)) return { error: NextResponse.json({ error: "Too many requests" }, { status: 429 }) } as const;
  const { admin, error } = await requireAdmin();
  if (error) return { error } as const;
  const { userId } = await context.params;
  if (!idSchema.safeParse(userId).success) return { error: NextResponse.json({ error: "Invalid user" }, { status: 400 }) } as const;
  const target = await prisma.user.findUnique({ where: { id: userId } });
  if (!target) return { error: NextResponse.json({ error: "User not found" }, { status: 404 }) } as const;
  // Super users come from the server's environment; nobody can lock them out or delete them from this screen.
  if (target.id === admin.id || isDiscordAdmin(target.discordId)) return { error: NextResponse.json({ error: "Super users can’t be changed here." }, { status: 400 }) } as const;
  return { admin, target } as const;
}

export async function PATCH(request: NextRequest, context: { params: Promise<{ userId: string }> }) {
  const checked = await guard(request, context);
  if ("error" in checked && checked.error) return checked.error;
  const { admin, target } = checked as Exclude<typeof checked, { error: NextResponse }>;
  const body = patchSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });

  if ("status" in body.data) {
    await prisma.user.update({ where: { id: target.id }, data: { status: body.data.status } });
    if (body.data.status === "blocked") await prisma.userSession.deleteMany({ where: { userId: target.id } });
    forgetUserSessions(target.id);
    await audit(admin.id, body.data.status === "blocked" ? "admin.access_removed" : "admin.access_restored", "user", target.id);
    return NextResponse.json({ ok: true, status: body.data.status });
  }
  const features = { ...resolveFeatures(target.features), ...Object.fromEntries(Object.entries(body.data.features).filter(([, value]) => value !== undefined)) };
  await prisma.user.update({ where: { id: target.id }, data: { features } });
  forgetUserSessions(target.id);
  await audit(admin.id, "admin.features_changed", "user", target.id, features);
  return NextResponse.json({ ok: true, features });
}

export async function DELETE(request: NextRequest, context: { params: Promise<{ userId: string }> }) {
  const checked = await guard(request, context);
  if ("error" in checked && checked.error) return checked.error;
  const { admin, target } = checked as Exclude<typeof checked, { error: NextResponse }>;
  // Best effort: revoke Google access before the encrypted tokens are erased with the account.
  const accounts = await prisma.googleAccount.findMany({ where: { userId: target.id }, include: { tokens: true } });
  const oauth = new google.auth.OAuth2(process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET);
  await Promise.all(accounts.map(async (account) => {
    if (!account.tokens) return;
    try { await oauth.revokeToken(decryptToken(account.tokens.encryptedRefreshToken ?? account.tokens.encryptedAccessToken)); } catch { /* deleting the row still ends CloudNest's access */ }
  }));
  await prisma.user.delete({ where: { id: target.id } });
  forgetUserSessions(target.id);
  await audit(admin.id, "admin.user_deleted", "user", target.id, { discordId: target.discordId });
  return NextResponse.json({ ok: true });
}
