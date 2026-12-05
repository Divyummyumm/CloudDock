import { prisma } from "@/lib/prisma";

export async function audit(userId: string | null, action: string, resourceType?: string, resourceId?: string, metadata?: Record<string, string | number | boolean | null>) {
  await prisma.auditLog.create({ data: { userId, action, resourceType, resourceId, metadata } });
}
