import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/admin";
import { audit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { rateLimited } from "@/lib/rate-limit";
import { validRequestOrigin } from "@/lib/security";

export const runtime = "nodejs";

export async function PUT(request: NextRequest) {
  if (!validRequestOrigin(request)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (rateLimited(request, "admin-settings", 30)) return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  const { admin, error } = await requireAdmin();
  if (error) return error;
  const body = z.object({ signupsOpen: z.boolean() }).strict().safeParse(await request.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  await prisma.appSetting.upsert({ where: { key: "signups_open" }, create: { key: "signups_open", value: String(body.data.signupsOpen) }, update: { value: String(body.data.signupsOpen) } });
  await audit(admin.id, body.data.signupsOpen ? "admin.signups_opened" : "admin.signups_closed", "setting", "signups_open");
  return NextResponse.json({ ok: true, signupsOpen: body.data.signupsOpen });
}
