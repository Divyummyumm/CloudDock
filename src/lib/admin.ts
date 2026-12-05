import { NextResponse } from "next/server";
import { currentUser, isDiscordAdmin } from "@/lib/security";

const NO_STORE = { "Cache-Control": "no-store" };

/** Admin access is decided on the server from DISCORD_ADMIN_USER_IDS, never from anything the browser sends. */
export async function requireAdmin() {
  const user = await currentUser();
  if (!user) return { admin: null, error: NextResponse.json({ error: "Sign in required" }, { status: 401, headers: NO_STORE }) } as const;
  if (!isDiscordAdmin(user.discordId)) return { admin: null, error: NextResponse.json({ error: "Administrator access required" }, { status: 403, headers: NO_STORE }) } as const;
  return { admin: user, error: null } as const;
}
