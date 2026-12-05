import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { currentUser } from "@/lib/security";
import { driveClientFor } from "@/lib/drive";
import { prisma } from "@/lib/prisma";
import { rateLimited } from "@/lib/rate-limit";

export const runtime = "nodejs";
const querySchema = z.object({ accountId: z.string().min(8).max(30).optional() }).strict();

export async function GET(request: NextRequest) {
  if (rateLimited(request, "drive-storage", 30)) return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  const parsed = querySchema.safeParse(Object.fromEntries(request.nextUrl.searchParams));
  if (!parsed.success) return NextResponse.json({ error: "Invalid query" }, { status: 400 });
  const accounts = await prisma.googleAccount.findMany({ where: { userId: user.id, ...(parsed.data.accountId ? { id: parsed.data.accountId } : {}), connectionStatus: "connected" }, select: { id: true, email: true, displayName: true, customName: true } });
  if (parsed.data.accountId && !accounts.some((account) => account.id === parsed.data.accountId)) return NextResponse.json({ error: "Account not found" }, { status: 404 });
  const result = await Promise.all(accounts.map(async (account) => {
    try {
      const { drive } = await driveClientFor(account.id, user.id);
      const about = await drive.about.get({ fields: "storageQuota(limit,usage,usageInDrive,usageInDriveTrash)" });
      const quota = about.data.storageQuota;
      return { accountId: account.id, email: account.email, name: account.customName || account.displayName || account.email, limit: quota?.limit ?? null, usage: quota?.usage ?? null, usageInDrive: quota?.usageInDrive ?? null, available: quota?.limit && quota.usage !== undefined && quota.usage !== null ? (BigInt(quota.limit) - BigInt(quota.usage)).toString() : null, error: null };
    } catch {
      return { accountId: account.id, email: account.email, name: account.customName || account.displayName || account.email, limit: null, usage: null, usageInDrive: null, available: null, error: "unavailable" };
    }
  }));
  const bytes = result.reduce((sum, item) => sum + (item.usage ? BigInt(item.usage) : BigInt(0)), BigInt(0));
  return NextResponse.json({ accounts: result, combinedUsage: bytes.toString(), accountsWithErrors: result.filter((item) => item.error).map((item) => item.accountId) }, { headers: { "Cache-Control": "private, no-store" } });
}
