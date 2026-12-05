// Pure rate-limiting logic (no framework imports) so it can be unit tested.

const IPV4 = /^(\d{1,3})(\.\d{1,3}){3}$/;
const IPV6 = /^[0-9a-f:.]+$/i;

function plausibleAddress(value) {
  return typeof value === "string" && value.length <= 45 && (IPV4.test(value) || (value.includes(":") && IPV6.test(value)));
}

/**
 * Picks the client address from proxy headers.
 * `trustedHops` = how many reverse proxies sit in front of the app (nginx = 1). The address is taken
 * that many entries from the RIGHT of X-Forwarded-For, because every proxy appends the peer it saw and
 * anything further left was supplied by the client and can be forged.
 * With 0 hops no header is trusted and all callers share the "direct" bucket.
 */
export function clientAddress(headers, trustedHops = 1) {
  if (!Number.isInteger(trustedHops) || trustedHops < 1) return "direct";
  const chain = (headers.get("x-forwarded-for") ?? "").split(",").map((part) => part.trim()).filter(Boolean);
  const candidate = chain.length >= trustedHops ? chain[chain.length - trustedHops] : headers.get("x-real-ip")?.trim();
  return plausibleAddress(candidate) ? candidate : "unknown";
}

export function createRateLimiter({ maxEntries = 10_000, now = () => Date.now() } = {}) {
  const buckets = new Map();
  return {
    size: () => buckets.size,
    /** true = the caller is over the limit and must be refused. */
    hit(key, limit, windowMs) {
      const time = now();
      const current = buckets.get(key);
      if (!current || current.resetAt <= time) {
        buckets.set(key, { count: 1, resetAt: time + windowMs });
        if (buckets.size > maxEntries) {
          for (const [item, value] of buckets) if (value.resetAt <= time) buckets.delete(item);
          while (buckets.size > maxEntries) buckets.delete(buckets.keys().next().value);
        }
        return limit < 1;
      }
      current.count += 1;
      return current.count > limit;
    },
  };
}
