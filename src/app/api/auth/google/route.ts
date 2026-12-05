import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { callbackUrl, cookieOptions, createOAuthState, currentUser, oauthCookie, sameSiteNavigation } from "@/lib/security";
import { rateLimited } from "@/lib/rate-limit";
import { scopesFor } from "@/lib/google-scopes.mjs";

export const runtime = "nodejs";
const querySchema = z.object({ level: z.enum(["read", "full"]).default("read"), account: z.string().min(8).max(30).optional() });

/**
 * Starts Google consent. New drives are always asked for read-only access.
 * `level=full` (with `account=<id>`) is the explicit "turn on upload & sharing" step for one drive.
 */
export async function GET(request: NextRequest) {
  if (!sameSiteNavigation(request)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (rateLimited(request, "google-oauth-start", 10)) return NextResponse.json({ error: "Too many requests" }, { status: 429, headers: { "Retry-After": "60" } });
  const user = await currentUser();
  if (!user) return NextResponse.redirect(new URL("/login", request.url));
  const query = querySchema.safeParse(Object.fromEntries(request.nextUrl.searchParams));
  if (!query.success) return NextResponse.redirect(new URL("/?drive=failed", request.url));
  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId) return NextResponse.redirect(new URL("/?drive=unavailable", request.url));
  try {
    // Only a drive the person owns can be named; its email pre-selects the right Google account.
    const target = query.data.account ? await prisma.googleAccount.findFirst({ where: { id: query.data.account, userId: user.id }, select: { email: true } }) : null;
    if (query.data.account && !target) return NextResponse.redirect(new URL("/?drive=failed", request.url));
    const state = await createOAuthState("google", user.id);
    const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    url.searchParams.set("client_id", clientId);
    url.searchParams.set("redirect_uri", callbackUrl("google"));
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", scopesFor(query.data.level));
    url.searchParams.set("access_type", "offline");
    url.searchParams.set("prompt", target ? "consent" : "consent select_account");
    if (target) url.searchParams.set("login_hint", target.email);
    url.searchParams.set("state", state);
    // Never carry over permissions granted earlier: the drive gets exactly the level that was asked for.
    url.searchParams.set("include_granted_scopes", "false");
    const response = NextResponse.redirect(url);
    response.cookies.set(oauthCookie("google"), state, { ...cookieOptions(new Date(Date.now() + 10 * 60_000)), maxAge: 600 });
    return response;
  } catch {
    await audit(user.id, "google.oauth_start_failed", "oauth").catch(() => undefined);
    return NextResponse.redirect(new URL("/?drive=unavailable", request.url));
  }
}
