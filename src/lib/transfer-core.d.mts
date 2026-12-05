import type { drive_v3 } from "googleapis";
export class TransferError extends Error { code: string; details: Record<string, unknown>; constructor(code: string, message: string, details?: Record<string, unknown>); }
export function transferFile(input: { source: drive_v3.Drive; destination: drive_v3.Drive; fileId: string; destinationFolderId?: string; move?: boolean; maxBytes?: number }): Promise<{ file: drive_v3.Schema$File; verification: "md5" | "size" | "converted"; sourceDisposition: "kept" | "trashed"; warning?: string }>;
