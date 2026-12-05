import { randomBytes } from "node:crypto";
import { decryptAesGcm, encryptAesGcm, hashSecret, safeEqual } from "@/lib/crypto-core.mjs";
import { consumeState, newState, oauthCookieName, STATE_TTL_MS } from "@/lib/oauth-core.mjs";
import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";

export { safeEqual };

export const SESSION_COOKIE = process.env.NODE_ENV === "production" ? "__Host-clouddock_session" : "clouddock_session";
const PRODUCTION = process.env.NODE_ENV === "production";
/** Each provider has its own state cookie so parallel Discord and Google flows cannot overwrite each other. */
export const oauthCookie = (provider: "discord" | "google"): string => oauthCookieName(provider, PRODUCTION);

export function isDiscordAdmin(discordId: string): boolean {
  const adminIds = (process.env.DISCORD_ADMIN_USER_IDS ?? "").split(",").map((id) => id.trim()).filter(Boolean);
  return adminIds.includes(discordId);
}
export const SESSION_DAYS = 14;

export function requireSecret(name: string): string {
  const value = process.env[name];
  if (!value || value.length < 32 || /^(change-me|your-|placeholder)/i.test(value)) {
    throw new Error(`Required secure environment variable ${name} is missing or too short`);
  }
  return value;
}

export function appOrigin(): string {
  const value = process.env.APP_URL;
  if (!value) throw new Error("APP_URL is required");
  const parsed = new URL(value);
  if (parsed.pathname !== "/" || parsed.search || parsed.hash || (process.env.NODE_ENV === "production" && parsed.protocol !== "https:")) {
    throw new Error("APP_URL must be an origin; production requires HTTPS");
  }
  return parsed.origin;
}

export function callbackUrl(provider: "discord" | "google"): string {
  return new URL(`/api/auth/${provider}/callback`, appOrigin()).toString();
}

export function encryptionKey(name = "TOKEN_ENCRYPTION_KEY"): Buffer {
  const raw = requireSecret(name);
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32 || key.toString("base64") !== raw) throw new Error(`${name} must be a base64-encoded 32-byte key`);
  return key;
}

export function encryptToken(plaintext: string): string {
  return encryptAesGcm(plaintext, encryptionKey());
}

export function decryptToken(payload: string): string {
  try { return decryptAesGcm(payload, encryptionKey()); }
  catch (error) {
    if (!process.env.TOKEN_ENCRYPTION_KEY_PREVIOUS) throw error;
    return decryptAesGcm(payload, encryptionKey("TOKEN_ENCRYPTION_KEY_PREVIOUS"));
  }
}

/** Removes expired one-time states and sessions. Cheap and bounded; called opportunistically, never on the hot path. */
let lastPurge = 0;
export async function purgeExpired(force = false): Promise<void> {
  const now = Date.now();
  if (!force && now - lastPurge < 5 * 60_000) return;
  lastPurge = now;
  const cutoff = new Date(now);
  await Promise.all([
    prisma.oAuthState.deleteMany({ where: { expiresAt: { lte: cutoff } } }),
    prisma.userSession.deleteMany({ where: { expiresAt: { lte: cutoff } } }),
  ]).catch(() => undefined);
}

export async function createOAuthState(provider: "discord" | "google", userId?: string): Promise<string> {
  const state = newState();
  await prisma.oAuthState.create({ data: { stateHash: hashSecret(state), provider, userId, expiresAt: new Date(Date.now() + STATE_TTL_MS) } });
  void purgeExpired();
  return state;
}

/**
 * Checks a callback: well-formed state, equal to this browser's provider-specific cookie, issued for this provider
 * (and this signed-in user when one is required), not expired, and consumed exactly once.
 */
export async function consumeOAuthState(state: string | null | undefined, cookie: string | null | undefined, provider: "discord" | "google", userId?: string | null): Promise<boolean> {
  return consumeState({
    find: (hash) => prisma.oAuthState.findUnique({ where: { stateHash: hash } }),
    removeIfPresent: async (id, hash) => (await prisma.oAuthState.deleteMany({ where: { id, stateHash: hash } })).count === 1,
  }, { state, cookie, provider, userId });
}

export const FEATURES = ["upload", "share", "download"] as const;
export type Feature = (typeof FEATURES)[number];
export type FeatureFlags = Record<Feature, boolean>;

/** Every feature is on unless an administrator switched it off for that person. */
export function resolveFeatures(raw: unknown): FeatureFlags {
  const stored = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  return Object.fromEntries(FEATURES.map((name) => [name, stored[name] !== false])) as FeatureFlags;
}

const SEEN_EVERY_MS = 60_000;

type CurrentUser = { id: string; sessionId: string; discordId: string; discordUsername: string; discordGlobalName: string | null; discordAvatar: string | null; features: FeatureFlags };
type CachedSession = { user: CurrentUser; expiresAt: number; checkedAt: number };

// A signed-in page makes several API calls at once, and a hosted database is slow to reach.
// Checking the session once every few seconds instead of on every call removes most of that wait.
// Anything that ends a session or changes access calls forgetUserSessions/forgetSession, so those take
// effect on the next request; the short TTL only bounds a missed case (e.g. a second server process).
// SESSION_CACHE_MS=0 disables the cache entirely (use it if more than one app replica ever runs).
const SESSION_CACHE_MS = Math.min(Math.max(Number(process.env.SESSION_CACHE_MS ?? 15_000) || 0, 0), 60_000);
const sessionCache: Map<string, CachedSession> = ((globalThis as unknown as { __cdSessions?: Map<string, CachedSession> }).__cdSessions ??= new Map());

export function forgetUserSessions(userId: string) {
  for (const [key, value] of sessionCache) if (value.user.id === userId) sessionCache.delete(key);
}
export function forgetSession(sessionId: string) {
  for (const [key, value] of sessionCache) if (value.user.sessionId === sessionId) sessionCache.delete(key);
}

export async function currentUser(): Promise<CurrentUser | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const key = hashSecret(token);
  const cached = sessionCache.get(key);
  if (SESSION_CACHE_MS > 0 && cached && Date.now() - cached.checkedAt < SESSION_CACHE_MS && cached.expiresAt > Date.now()) return cached.user;
  sessionCache.delete(key);
  const session = await prisma.userSession.findUnique({ where: { sessionTokenHash: key }, include: { user: true } });
  if (!session || session.expiresAt <= new Date()) {
    if (session) await prisma.userSession.deleteMany({ where: { id: session.id } });
    return null;
  }
  // "Remove access" takes effect on the very next request, not at session expiry.
  if (session.user.status !== "active") {
    await prisma.userSession.deleteMany({ where: { id: session.id } });
    return null;
  }
  const seen = session.user.lastSeenAt?.getTime() ?? 0;
  if (Date.now() - seen > SEEN_EVERY_MS) void prisma.user.update({ where: { id: session.user.id }, data: { lastSeenAt: new Date() } }).catch(() => undefined);
  const user: CurrentUser = { id: session.user.id, sessionId: session.id, discordId: session.user.discordId, discordUsername: session.user.discordUsername, discordGlobalName: session.user.discordGlobalName, discordAvatar: session.user.discordAvatar, features: resolveFeatures(session.user.features) };
  if (sessionCache.size > 500) sessionCache.clear();
  if (SESSION_CACHE_MS > 0) sessionCache.set(key, { user, expiresAt: session.expiresAt.getTime(), checkedAt: Date.now() });
  return user;
}

/** Signed-in user who must also hold a feature. Returns null when missing, so callers answer 403. */
export async function userWithFeature(feature: Feature) {
  const user = await currentUser();
  if (!user) return { user: null, allowed: false } as const;
  return { user, allowed: user.features[feature] || isDiscordAdmin(user.discordId) } as const;
}

export async function signupsOpen(): Promise<boolean> {
  const row = await prisma.appSetting.findUnique({ where: { key: "signups_open" } });
  return row ? row.value !== "false" : true;
}

export async function createSession(userId: string): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60_000);
  await prisma.userSession.create({ data: { userId, sessionTokenHash: hashSecret(token), expiresAt } });
  void purgeExpired();
  return { token, expiresAt };
}

export function cookieOptions(expiresAt?: Date) {
  return { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax" as const, path: "/", ...(expiresAt ? { expires: expiresAt } : {}) };
}

export function validRequestOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  try { return new URL(origin).origin === appOrigin(); } catch { return false; }
}

export function sameSiteNavigation(request: Request): boolean {
  const site = request.headers.get("sec-fetch-site");
  return site === "same-origin" || site === "none";
}
