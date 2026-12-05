export type AccessLevel = "read" | "full";
export const READ_SCOPE: string;
export const FULL_SCOPE: string;
export function scopesFor(level: AccessLevel): string;
export function levelFromGranted(scope: string | null | undefined): AccessLevel | null;
