import { NextRequest, NextResponse } from "next/server";
import { callbackUrl, cookieOptions, createOAuthState, oauthCookie, sameSiteNavigation } from "@/lib/security";
import { rateLimited } from "@/lib/rate-limit";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  if (!sameSiteNavigation(request)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (rateLimited(request, "discord-oauth-start", 10)) return NextResponse.json({ error: "Too many requests" }, { status: 429, headers: { "Retry-After": "60" } });
  try {
    const clientId = process.env.DISCORD_CLIENT_ID;
    if (!clientId) return NextResponse.redirect(new URL("/login?auth=unavailable", request.url));
    const state = await createOAuthState("discord");
    const url = new URL("https://discord.com/oauth2/authorize");
    url.searchParams.set("client_id", clientId);
    url.searchParams.set("redirect_uri", callbackUrl("discord"));
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", "identify");
    url.searchParams.set("state", state);
    const response = NextResponse.redirect(url);
    response.cookies.set(oauthCookie("discord"), state, { ...cookieOptions(new Date(Date.now() + 10 * 60_000)), maxAge: 600 });
    return response;
  } catch {
    return NextResponse.redirect(new URL("/login?auth=unavailable", request.url));
  }
}
