export function sanitizeFileName(input: unknown, fallback?: string): string;
export function sniffType(bytes: Uint8Array): string | null;
export function checkUploadHead(declaredType: string | null | undefined, head: Uint8Array, options?: { blockExecutables?: boolean }): { ok: true; mimeType: string } | { ok: false; reason: "invalid_type" | "executable" | "mismatch" };
