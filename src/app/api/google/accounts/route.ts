import { NextResponse } from "next/server";
import { currentUser } from "@/lib/security";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

export async function GET() {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  const accounts = await prisma.googleAccount.findMany({ where: { userId: user.id }, orderBy: { createdAt: "asc" }, select: { id: true, email: true, displayName: true, avatar: true, customName: true, connectionStatus: true, accessLevel: true, lastSyncedAt: true, createdAt: true } });
  return NextResponse.json({ accounts }, { headers: { "Cache-Control": "no-store" } });
}
