import { redirect } from "next/navigation";
import { currentUser, isDiscordAdmin } from "@/lib/security";

export const runtime = "nodejs";

// The admin panel lives inside the app so it shares navigation, toasts and the current theme.
export default async function AdminPage() {
  const session = await currentUser();
  if (!session) redirect("/login");
  if (!isDiscordAdmin(session.discordId)) redirect("/");
  redirect("/#admin");
}
