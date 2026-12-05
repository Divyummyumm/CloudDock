import { NextRequest, NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { currentUser, decryptToken, encryptToken, validRequestOrigin } from "@/lib/security";
import { rateLimited } from "@/lib/rate-limit";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  if (!validRequestOrigin(request)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (rateLimited(request, "token-key-rotation", 2)) return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  if (!process.env.TOKEN_ENCRYPTION_KEY_PREVIOUS) return NextResponse.json({ error: "Set the previous encryption key before rotating credentials" }, { status: 409 });
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  try {
    const accounts = await prisma.googleAccount.findMany({ where: { userId: user.id }, include: { tokens: true } });
    const tokens = accounts.flatMap((account) => account.tokens ? [account.tokens] : []);
    await prisma.$transaction(tokens.map((token) => prisma.googleOAuthToken.update({
      where: { googleAccountId: token.googleAccountId },
      data: {
        encryptedAccessToken: encryptToken(decryptToken(token.encryptedAccessToken)),
        encryptedRefreshToken: token.encryptedRefreshToken ? encryptToken(decryptToken(token.encryptedRefreshToken)) : null,
        encryptionVersion: { increment: 1 },
      },
    })));
    await audit(user.id, "google.token_keys_rotated", "google_account", undefined, { count: tokens.length });
    return NextResponse.json({ rotated: tokens.length });
  } catch {
    return NextResponse.json({ error: "Credential rotation failed; keep both encryption keys configured" }, { status: 500 });
  }
}
