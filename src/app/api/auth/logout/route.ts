import { NextRequest, NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { currentUser, cookieOptions, forgetSession, SESSION_COOKIE, validRequestOrigin } from "@/lib/security";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  if (!validRequestOrigin(request)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const session = await currentUser();
  if (session) {
    await prisma.userSession.deleteMany({ where: { id: session.sessionId } });
    forgetSession(session.sessionId);
    await audit(session.id, "session.logout", "session", session.sessionId);
  }
  const response = NextResponse.json({ ok: true });
  response.cookies.set(SESSION_COOKIE, "", { ...cookieOptions(new Date(0)), maxAge: 0 });
  return response;
}
