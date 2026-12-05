import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { currentUser } from "@/lib/security";
import { prisma } from "@/lib/prisma";
import { rateLimited } from "@/lib/rate-limit";

export const runtime = "nodejs";
const querySchema = z.object({ fileId: z.string().min(1).max(100).optional(), cursor: z.string().min(1).max(30).optional(), limit: z.coerce.number().int().min(1).max(100).default(30) }).strict();

/** The signed-in person's own file activity (uploads, renames, moves, trash, transfers, link changes). Never other people's. */
export async function GET(request: NextRequest) {
  if (rateLimited(request, "drive-activity", 60)) return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  const query = querySchema.safeParse(Object.fromEntries(request.nextUrl.searchParams));
  if (!query.success) return NextResponse.json({ error: "Invalid query" }, { status: 400 });
  const rows = await prisma.auditLog.findMany({
    where: { userId: user.id, resourceType: "drive_file", action: { startsWith: "file." }, ...(query.data.fileId ? { resourceId: query.data.fileId } : {}) },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: query.data.limit + 1,
    ...(query.data.cursor ? { cursor: { id: query.data.cursor }, skip: 1 } : {}),
    select: { id: true, action: true, resourceId: true, metadata: true, createdAt: true },
  });
  const page = rows.slice(0, query.data.limit);
  return NextResponse.json({ activity: page, nextCursor: rows.length > query.data.limit ? page[page.length - 1].id : null }, { headers: { "Cache-Control": "private, no-store" } });
}
