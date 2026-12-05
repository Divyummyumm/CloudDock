export const GOOGLE_PREFIX: string;
export const FOLDER: string;
export const SHORTCUT: string;
export const EXPORT_FORMATS: Record<string, Record<string, { mime: string; ext: string }>>;
export function exportTarget(nativeType: string, format?: string): { mime: string; ext: string } | null;
export const TRANSFER_CONVERSION: Record<string, string>;
export const PREVIEWABLE: Set<string>;
export function previewPlan(mimeType: string): { kind: "media"; contentType: string } | { kind: "export"; contentType: string; exportMime: string } | null;
export function contentDisposition(disposition: "attachment" | "inline", name: string): string;
