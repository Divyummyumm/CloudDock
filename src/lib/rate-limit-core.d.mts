export function clientAddress(headers: { get(name: string): string | null }, trustedHops?: number): string;
export function createRateLimiter(options?: { maxEntries?: number; now?: () => number }): { size(): number; hit(key: string, limit: number, windowMs: number): boolean };
