import { NextRequest, NextResponse } from "next/server";
import { google } from "googleapis";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { appOrigin, callbackUrl, consumeOAuthState, cookieOptions, currentUser, encryptToken, oauthCookie } from "@/lib/security";
import { rateLimited } from "@/lib/rate-limit";
import { levelFromGranted } from "@/lib/google-scopes.mjs";

export const runtime = "nodejs";
const callbackSchema = z.object({ code: z.string().min(1).max(2048), state: z.string().length(43) });
const STATE_COOKIE = () => oauthCookie("google");

export async function GET(request: NextRequest) {
  if (rateLimited(request, "google-oauth-callback", 20)) return NextResponse.json({ error: "Too many requests" }, { status: 429, headers: { "Retry-After": "60" } });
  const params = new URL(request.url).searchParams;
  const values = callbackSchema.safeParse({ code: params.get("code"), state: params.get("state") });
  const stateCookie = request.cookies.get(STATE_COOKIE())?.value;
  const user = await currentUser();
  if (!values.success || !user || !await consumeOAuthState(values.data.state, stateCookie, "google", user.id)) {
    return NextResponse.redirect(new URL("/?drive=failed", appOrigin()));
  }
  try {
    const clientId = process.env.GOOGLE_CLIENT_ID;
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
    if (!clientId || !clientSecret) throw new Error("Google OAuth is not configured");
    const oauth = new google.auth.OAuth2(clientId, clientSecret, callbackUrl("google"));
    const { tokens } = await oauth.getToken(values.data.code);
    if (!tokens.access_token) throw new Error("Google did not return an access token");
    // Google lets people untick individual permissions on the consent screen. The level saved is what
    // Google actually granted, not what was asked for.
    const level = levelFromGranted(tokens.scope);
    if (!level) {
      const denied = NextResponse.redirect(new URL("/?drive=permission", appOrigin()));
      denied.cookies.set(STATE_COOKIE(), "", { ...cookieOptions(new Date(0)), maxAge: 0 });
      return denied;
    }
    oauth.setCredentials(tokens);
    const oauth2 = google.oauth2({ version: "v2", auth: oauth });
    const profile = z.object({ id: z.string().min(1).max(100), email: z.string().email().max(254), name: z.string().transform((value) => value.slice(0, 100)).nullable().optional(), picture: z.string().url().max(500).nullable().optional() }).parse((await oauth2.userinfo.get()).data);
    const account = await prisma.googleAccount.upsert({
      where: { userId_googleAccountId: { userId: user.id, googleAccountId: profile.id } },
      create: { userId: user.id, googleAccountId: profile.id, email: profile.email, displayName: profile.name ?? null, avatar: profile.picture ?? null, connectionStatus: "connected", accessLevel: level, tokens: { create: { encryptedAccessToken: encryptToken(tokens.access_token), encryptedRefreshToken: tokens.refresh_token ? encryptToken(tokens.refresh_token) : null, tokenExpiresAt: tokens.expiry_date ? new Date(tokens.expiry_date) : null, encryptionVersion: 1 } } },
      update: { email: profile.email, displayName: profile.name ?? null, avatar: profile.picture ?? null, connectionStatus: "connected", accessLevel: level, tokens: { upsert: { create: { encryptedAccessToken: encryptToken(tokens.access_token), encryptedRefreshToken: tokens.refresh_token ? encryptToken(tokens.refresh_token) : null, tokenExpiresAt: tokens.expiry_date ? new Date(tokens.expiry_date) : null, encryptionVersion: 1 }, update: { encryptedAccessToken: encryptToken(tokens.access_token), ...(tokens.refresh_token ? { encryptedRefreshToken: encryptToken(tokens.refresh_token) } : {}), tokenExpiresAt: tokens.expiry_date ? new Date(tokens.expiry_date) : null, encryptionVersion: 1 } } } },
    });
    await audit(user.id, "google.account_connected", "google_account", account.id, { accessLevel: level });
    const response = NextResponse.redirect(new URL(level === "full" ? "/?drive=full" : "/?drive=connected", appOrigin()));
    response.cookies.set(STATE_COOKIE(), "", { ...cookieOptions(new Date(0)), maxAge: 0 });
    return response;
  } catch {
    await audit(user.id, "google.oauth_failed", "oauth").catch(() => undefined);
    const response = NextResponse.redirect(new URL("/?drive=failed", appOrigin()));
    response.cookies.set(STATE_COOKIE(), "", { ...cookieOptions(new Date(0)), maxAge: 0 });
    return response;
  }
}
