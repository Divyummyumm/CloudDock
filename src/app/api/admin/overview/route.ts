import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin";
import { isDiscordAdmin, resolveFeatures, signupsOpen } from "@/lib/security";
import { prisma } from "@/lib/prisma";
import { rateLimited } from "@/lib/rate-limit";

export const runtime = "nodejs";
const ONLINE_WINDOW_MS = 2 * 60_000;

export async function GET(request: NextRequest) {
  if (rateLimited(request, "admin-overview", 60)) return NextResponse.json({ error: "Too many requests" }, { status: 429, headers: { "Retry-After": "60", "Cache-Control": "no-store" } });
  const { admin, error } = await requireAdmin();
  if (error) return error;

  const onlineSince = new Date(Date.now() - ONLINE_WINDOW_MS);
  const [total, online, pending, blocked, open, users, events, drives, connectedDrives, activeSessions] = await Promise.all([
    prisma.user.count(),
    prisma.user.count({ where: { status: "active", lastSeenAt: { gt: onlineSince } } }),
    prisma.user.count({ where: { status: "pending" } }),
    prisma.user.count({ where: { status: "blocked" } }),
    signupsOpen(),
    prisma.user.findMany({
      orderBy: { createdAt: "asc" }, take: 200,
      select: { id: true, discordId: true, discordUsername: true, discordGlobalName: true, discordAvatar: true, status: true, lastSeenAt: true, lastLoginAt: true, features: true, createdAt: true, _count: { select: { googleAccounts: true } } },
    }),
    prisma.auditLog.findMany({ orderBy: { createdAt: "desc" }, take: 30, select: { id: true, action: true, resourceType: true, createdAt: true, user: { select: { discordUsername: true, discordGlobalName: true } } } }),
    prisma.googleAccount.count(),
    prisma.googleAccount.count({ where: { connectionStatus: "connected" } }),
    prisma.userSession.count({ where: { expiresAt: { gt: new Date() } } }),
  ]);

  return NextResponse.json({
    stats: { total, online, pending, blocked, drives, connectedDrives, activeSessions },
    signupsOpen: open,
    users: users.map((user) => ({
      id: user.id, discordId: user.discordId, username: user.discordUsername, globalName: user.discordGlobalName, avatar: user.discordAvatar,
      status: user.status, online: user.status === "active" && Boolean(user.lastSeenAt && user.lastSeenAt > onlineSince),
      lastSeenAt: user.lastSeenAt?.toISOString() ?? null, lastLoginAt: user.lastLoginAt?.toISOString() ?? null, createdAt: user.createdAt.toISOString(),
      drives: user._count.googleAccounts, features: resolveFeatures(user.features), superUser: isDiscordAdmin(user.discordId), you: user.id === admin.id,
    })),
    events: events.map((event) => ({ id: event.id, action: event.action, resourceType: event.resourceType, createdAt: event.createdAt.toISOString(), actor: event.user?.discordGlobalName || event.user?.discordUsername || "Someone" })),
  }, { headers: { "Cache-Control": "no-store" } });
}
