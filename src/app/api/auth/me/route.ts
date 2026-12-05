import { NextResponse } from "next/server";
import { currentUser, isDiscordAdmin } from "@/lib/security";

export const runtime = "nodejs";

export async function GET() {
  const user = await currentUser();
  if (!user) return NextResponse.json({ user: null }, { status: 200, headers: { "Cache-Control": "no-store" } });
  const { id, discordId, discordUsername, discordGlobalName, discordAvatar, features } = user;
  return NextResponse.json({ user: { id, discordId, discordUsername, discordGlobalName, discordAvatar, isAdmin: isDiscordAdmin(discordId), features } }, { headers: { "Cache-Control": "no-store" } });
}
