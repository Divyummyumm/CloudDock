// Upload validation that does not trust the browser: names are cleaned and the first bytes are inspected.

const RESERVED_WINDOWS = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

/** Returns a safe Drive file name. Never returns an empty string. Path separators, control and bidi characters are removed. */
export function sanitizeFileName(input, fallback = "upload") {
  let name = String(input ?? "").normalize("NFC");
  name = name.replace(/[\u0000-\u001f\u007f-\u009f‪-‮⁦-⁩​-‏﻿]/g, "");
  name = name.replace(/[\\/:*?"<>|]/g, "_");
  name = name.replace(/^[.\s]+/, "").replace(/[.\s]+$/, "");
  if (name.length > 255) {
    const dot = name.lastIndexOf(".");
    const ext = dot > 0 && name.length - dot <= 16 ? name.slice(dot) : "";
    name = name.slice(0, 255 - ext.length) + ext;
  }
  if (!name || RESERVED_WINDOWS.test(name)) name = name ? `_${name}` : fallback;
  return name;
}

const startsWith = (bytes, signature, offset = 0) => signature.every((value, index) => bytes[offset + index] === value);
const ascii = (bytes, text, offset = 0) => startsWith(bytes, [...text].map((c) => c.charCodeAt(0)), offset);

/** Detects a type from content. Returns null when the bytes match nothing known (plain text, CSV, etc.). */
export function sniffType(bytes) {
  if (bytes.length >= 8 && startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (bytes.length >= 3 && startsWith(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (ascii(bytes, "GIF87a") || ascii(bytes, "GIF89a")) return "image/gif";
  if (bytes.length >= 12 && ascii(bytes, "RIFF") && ascii(bytes, "WEBP", 8)) return "image/webp";
  if (ascii(bytes, "%PDF-")) return "application/pdf";
  if (startsWith(bytes, [0x50, 0x4b, 0x03, 0x04]) || startsWith(bytes, [0x50, 0x4b, 0x05, 0x06])) return "application/zip";
  if (startsWith(bytes, [0x1f, 0x8b])) return "application/gzip";
  if (startsWith(bytes, [0x7f, 0x45, 0x4c, 0x46])) return "application/x-elf";
  if (startsWith(bytes, [0x4d, 0x5a])) return "application/x-msdownload";
  if (startsWith(bytes, [0xca, 0xfe, 0xba, 0xbe]) || startsWith(bytes, [0xcf, 0xfa, 0xed, 0xfe]) || startsWith(bytes, [0xfe, 0xed, 0xfa, 0xcf])) return "application/x-mach-binary";
  return null;
}

// Declared types whose content has a fixed signature. OOXML/ODF files are zip containers.
const ZIP_BASED = /^application\/(vnd\.openxmlformats-officedocument\..+|vnd\.oasis\.opendocument\..+|zip|x-zip-compressed|epub\+zip|java-archive)$/;
const NATIVE = new Set(["image/png", "image/jpeg", "image/gif", "image/webp", "application/pdf"]);
// Executable formats are refused outright: CloudNest is a file manager, not a place to stage binaries.
const BLOCKED = new Set(["application/x-elf", "application/x-msdownload", "application/x-mach-binary"]);

/**
 * Decides whether an upload may proceed given what the browser claimed and what the first bytes show.
 * Returns { ok: true, mimeType } with the type that should be sent to Google, or { ok: false, reason }.
 */
export function checkUploadHead(declaredType, head, { blockExecutables = true } = {}) {
  const declared = String(declaredType ?? "application/octet-stream").split(";")[0].trim().toLowerCase().slice(0, 255) || "application/octet-stream";
  if (!/^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/.test(declared)) return { ok: false, reason: "invalid_type" };
  const sniffed = sniffType(head);
  if (blockExecutables && sniffed && BLOCKED.has(sniffed)) return { ok: false, reason: "executable" };
  if (NATIVE.has(declared) && sniffed !== declared) return { ok: false, reason: "mismatch" };
  if (ZIP_BASED.test(declared) && sniffed !== "application/zip") return { ok: false, reason: "mismatch" };
  // Generic claims are replaced by what the content really is.
  if ((declared === "application/octet-stream") && sniffed && NATIVE.has(sniffed)) return { ok: true, mimeType: sniffed };
  // Never let an image/pdf signature travel under a script-capable type.
  if (sniffed && NATIVE.has(sniffed) && sniffed !== declared) return { ok: false, reason: "mismatch" };
  return { ok: true, mimeType: declared };
}
