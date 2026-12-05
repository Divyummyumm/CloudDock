import { randomBytes } from "node:crypto";
import { createHash, timingSafeEqual } from "node:crypto";

export const OAUTH_PROVIDERS = ["discord", "google"];
export const STATE_TTL_MS = 10 * 60_000;

const sha256 = (value) => createHash("sha256").update(value, "utf8").digest("hex");
const equal = (a, b) => { const x = Buffer.from(a); const y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };

/** One cookie per provider, so a Discord and a Google flow started in the same browser cannot overwrite each other. */
export function oauthCookieName(provider, production) {
  if (!OAUTH_PROVIDERS.includes(provider)) throw new Error("Unknown OAuth provider");
  return `${production ? "__Host-" : ""}clouddock_oauth_${provider}`;
}

export function newState() {
  return randomBytes(32).toString("base64url");
}

/** Shape check only; 32 random bytes encode to exactly 43 base64url characters. */
export function wellFormedState(value) {
  return typeof value === "string" && /^[A-Za-z0-9_-]{43}$/.test(value);
}

/**
 * Validates a callback. `store` needs: find(hash) -> {id, provider, userId, expiresAt}|null and
 * removeIfPresent(id, hash) -> boolean (atomic delete; true only for the one caller that removed it).
 * Checks, in order: format, browser-cookie binding, provider, owner binding, expiry, single use.
 */
export async function consumeState(store, { state, cookie, provider, userId, now = new Date() }) {
  if (!wellFormedState(state) || !wellFormedState(cookie) || !equal(state, cookie)) return false;
  const hash = sha256(state);
  const row = await store.find(hash);
  if (!row || row.provider !== provider) return false;
  if (userId !== undefined && row.userId !== userId) return false;
  if (row.expiresAt <= now) { await store.removeIfPresent(row.id, hash); return false; }
  return store.removeIfPresent(row.id, hash);
}

/** Only an https:// URL on exactly the configured origin with the exact callback path is accepted. */
export function callbackMatches(candidate, origin, provider) {
  try {
    const url = new URL(candidate);
    const expected = new URL(`/api/auth/${provider}/callback`, origin);
    return url.origin === expected.origin && url.pathname === expected.pathname && !url.search && !url.hash && !url.username && !url.password;
  } catch { return false; }
}
