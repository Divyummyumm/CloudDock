import { clientAddress, createRateLimiter } from "@/lib/rate-limit-core.mjs";

// Limiter state is per process. docker-compose.yml runs a single app replica; see SECURITY.md before scaling out.
const limiter = ((globalThis as unknown as { __cdLimiter?: ReturnType<typeof createRateLimiter> }).__cdLimiter ??= createRateLimiter());

/** Number of reverse proxies in front of the app (the bundled Nginx is 1). Set TRUSTED_PROXY_HOPS=0 to trust no proxy header. */
function trustedHops(): number {
  const raw = process.env.TRUSTED_PROXY_HOPS;
  if (raw === undefined || raw === "") return 1;
  const value = Number(raw);
  return Number.isInteger(value) && value >= 0 && value <= 5 ? value : 1;
}

/** Keyed by route name and client address. Returns true when the caller must be refused with 429. */
export function rateLimited(request: Request, name: string, limit = 60, windowMs = 60_000): boolean {
  return limiter.hit(`${name}:${clientAddress(request.headers, trustedHops())}`, limit, windowMs);
}

/** Per-signed-in-user limit, for routes where one person behind a shared address should not starve others. */
export function userRateLimited(userId: string, name: string, limit: number, windowMs = 60_000): boolean {
  return limiter.hit(`${name}:user:${userId}`, limit, windowMs);
}
