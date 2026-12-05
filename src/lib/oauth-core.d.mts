export const OAUTH_PROVIDERS: readonly ["discord", "google"];
export const STATE_TTL_MS: number;
export type OAuthStateRow = { id: string; provider: string; userId: string | null; expiresAt: Date };
export type OAuthStateStore = { find(hash: string): Promise<OAuthStateRow | null>; removeIfPresent(id: string, hash: string): Promise<boolean> };
export function oauthCookieName(provider: "discord" | "google", production: boolean): string;
export function newState(): string;
export function wellFormedState(value: unknown): boolean;
export function consumeState(store: OAuthStateStore, input: { state: string | null | undefined; cookie: string | null | undefined; provider: "discord" | "google"; userId?: string | null; now?: Date }): Promise<boolean>;
export function callbackMatches(candidate: string, origin: string, provider: "discord" | "google"): boolean;
