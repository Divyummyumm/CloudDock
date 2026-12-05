import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { listDriveFiles } from "@/lib/drive";
import { currentUser } from "@/lib/security";
import { rateLimited } from "@/lib/rate-limit";

export const runtime = "nodejs";
const querySchema = z.object({ accountId: z.string().min(8).max(30).optional(), folderId: z.string().min(1).max(200).optional(), q: z.string().max(200).optional(), mimeType: z.string().max(255).optional(), pageSize: z.coerce.number().int().min(1).max(100).optional(), pageToken: z.string().max(8192).optional(), view: z.enum(["all_files", "recent", "starred", "shared_with_me", "trash"]).optional(), sort: z.enum(["modified", "name", "size"]).optional() }).strict();

export async function GET(request: NextRequest) {
  if (rateLimited(request, "drive-files", 60)) return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  const parsed = querySchema.safeParse(Object.fromEntries(request.nextUrl.searchParams));
  if (!parsed.success) return NextResponse.json({ error: "Invalid query" }, { status: 400 });
  try {
    return NextResponse.json(await listDriveFiles(user.id, parsed.data), { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    const status = message === "ACCOUNT_NOT_FOUND" ? 404 : message === "INVALID_PAGE_TOKEN" ? 400 : 503;
    return NextResponse.json({ error: status === 503 ? "Unable to list Drive files" : status === 404 ? "Account not found" : "Invalid page token" }, { status, headers: { "Cache-Control": "no-store" } });
  }
}
