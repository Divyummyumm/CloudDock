import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { currentUser, cookieOptions, forgetUserSessions, SESSION_COOKIE, validRequestOrigin } from "@/lib/security";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

export async function GET() {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  const sessions = await prisma.userSession.findMany({ where: { userId: user.id, expiresAt: { gt: new Date() } }, orderBy: { createdAt: "desc" }, select: { id: true, createdAt: true, expiresAt: true } });
  return NextResponse.json({ sessions: sessions.map((session) => ({ ...session, current: session.id === user.sessionId })) }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function DELETE(request: NextRequest) {
  if (!validRequestOrigin(request)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  const body = z.object({ preserveCurrent: z.boolean().default(false) }).strict().safeParse(await request.json().catch(() => ({})));
  if (!body.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const where = { userId: user.id, ...(body.data.preserveCurrent ? { id: { not: user.sessionId } } : {}) };
  const revoked = await prisma.userSession.deleteMany({ where });
  forgetUserSessions(user.id);
  await audit(user.id, "session.revoke_all", "session", undefined, { count: revoked.count });
  const response = NextResponse.json({ revoked: revoked.count });
  if (!body.data.preserveCurrent) response.cookies.set(SESSION_COOKIE, "", { ...cookieOptions(new Date(0)), maxAge: 0 });
  return response;
}
