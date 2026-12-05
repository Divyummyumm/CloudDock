import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { appOrigin, callbackUrl, consumeOAuthState, cookieOptions, createSession, currentUser, forgetSession, isDiscordAdmin, oauthCookie, SESSION_COOKIE, signupsOpen } from "@/lib/security";
import { prisma } from "@/lib/prisma";
import { rateLimited } from "@/lib/rate-limit";

export const runtime = "nodejs";
const callbackSchema = z.object({ code: z.string().min(1).max(2048), state: z.string().length(43) });
const STATE_COOKIE = () => oauthCookie("discord");

export async function GET(request: NextRequest) {
  if (rateLimited(request, "discord-oauth-callback", 20)) return NextResponse.json({ error: "Too many requests" }, { status: 429, headers: { "Retry-After": "60" } });
  const url = new URL(request.url);
  const values = callbackSchema.safeParse({ code: url.searchParams.get("code"), state: url.searchParams.get("state") });
  const stateCookie = request.cookies.get(STATE_COOKIE())?.value;
  if (!values.success || !await consumeOAuthState(values.data.state, stateCookie, "discord")) {
    return NextResponse.redirect(new URL("/login?auth=failed", appOrigin()));
  }
  try {
    const clientId = process.env.DISCORD_CLIENT_ID;
    const clientSecret = process.env.DISCORD_CLIENT_SECRET;
    if (!clientId || !clientSecret) throw new Error("Discord OAuth is not configured");
    const tokenResponse = await fetch("https://discord.com/api/oauth2/token", {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, grant_type: "authorization_code", code: values.data.code, redirect_uri: callbackUrl("discord") }),
      cache: "no-store",
    });
    if (!tokenResponse.ok) throw new Error("Discord token exchange failed");
    const token = z.object({ access_token: z.string().min(1), token_type: z.string().min(1) }).parse(await tokenResponse.json());
    const profileResponse = await fetch("https://discord.com/api/users/@me", { headers: { Authorization: `${token.token_type} ${token.access_token}` }, cache: "no-store" });
    if (!profileResponse.ok) throw new Error("Discord profile request failed");
    const profile = z.object({ id: z.string().regex(/^\d{17,20}$/), username: z.string().min(1).max(100), global_name: z.string().max(100).nullable().optional(), avatar: z.string().max(255).nullable().optional() }).parse(await profileResponse.json());
    const existing = await prisma.user.findUnique({ where: { discordId: profile.id } });
    const refused = (reason: "blocked" | "closed", userId: string | null) => {
      const response = NextResponse.redirect(new URL(`/login?auth=${reason}`, appOrigin()));
      response.cookies.set(STATE_COOKIE(), "", { ...cookieOptions(new Date(0)), maxAge: 0 });
      return audit(userId, reason === "blocked" ? "discord.login_blocked" : "discord.signup_closed", "user", userId ?? undefined).catch(() => undefined).then(() => response);
    };
    // Administrators from the environment can always get in, so nobody can lock the owner out.
    if (existing && existing.status !== "active" && !isDiscordAdmin(profile.id)) return await refused("blocked", existing.id);
    if (!existing && !isDiscordAdmin(profile.id) && !await signupsOpen()) return await refused("closed", null);
    const profileData = { discordUsername: profile.username, discordGlobalName: profile.global_name ?? null, discordAvatar: profile.avatar ?? null, lastLoginAt: new Date(), lastSeenAt: new Date() };
    const user = await prisma.user.upsert({ where: { discordId: profile.id }, create: { discordId: profile.id, ...profileData }, update: { ...profileData, ...(existing && existing.status !== "active" ? { status: "active" } : {}) } });
    const previousSession = await currentUser();
    if (previousSession) { await prisma.userSession.deleteMany({ where: { id: previousSession.sessionId } }); forgetSession(previousSession.sessionId); }
    const session = await createSession(user.id);
    await audit(user.id, "discord.login", "user", user.id);
    const response = NextResponse.redirect(new URL("/", appOrigin()));
    response.cookies.set(SESSION_COOKIE, session.token, { ...cookieOptions(session.expiresAt), maxAge: 14 * 24 * 60 * 60 });
    response.cookies.set(STATE_COOKIE(), "", { ...cookieOptions(new Date(0)), maxAge: 0 });
    return response;
  } catch {
    await audit(null, "discord.login_failed", "oauth").catch(() => undefined);
    const response = NextResponse.redirect(new URL("/login?auth=failed", appOrigin()));
    response.cookies.set(STATE_COOKIE(), "", { ...cookieOptions(new Date(0)), maxAge: 0 });
    return response;
  }
}
