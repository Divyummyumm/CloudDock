// Google-native files (Docs, Sheets, Slides, Drawings) have no bytes of their own; they are exported or converted.

export const GOOGLE_PREFIX = "application/vnd.google-apps.";
export const FOLDER = `${GOOGLE_PREFIX}folder`;
export const SHORTCUT = `${GOOGLE_PREFIX}shortcut`;

const OFFICE = {
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
};

/** native type -> { format key -> { mime, ext } }. The first entry of each is the default. */
export const EXPORT_FORMATS = {
  [`${GOOGLE_PREFIX}document`]: { pdf: { mime: "application/pdf", ext: ".pdf" }, docx: { mime: OFFICE.docx, ext: ".docx" }, txt: { mime: "text/plain", ext: ".txt" } },
  [`${GOOGLE_PREFIX}spreadsheet`]: { pdf: { mime: "application/pdf", ext: ".pdf" }, xlsx: { mime: OFFICE.xlsx, ext: ".xlsx" }, csv: { mime: "text/csv", ext: ".csv" } },
  [`${GOOGLE_PREFIX}presentation`]: { pdf: { mime: "application/pdf", ext: ".pdf" }, pptx: { mime: OFFICE.pptx, ext: ".pptx" } },
  [`${GOOGLE_PREFIX}drawing`]: { pdf: { mime: "application/pdf", ext: ".pdf" }, png: { mime: "image/png", ext: ".png" } },
};

/** Returns { mime, ext } for a native type and requested format (default pdf), or null if unsupported. */
export function exportTarget(nativeType, format = "pdf") {
  const options = EXPORT_FORMATS[nativeType];
  return options && Object.hasOwn(options, format) ? options[format] : null;
}

/** For copying native files between accounts: export as Office format, re-import with conversion to the same native type. */
export const TRANSFER_CONVERSION = {
  [`${GOOGLE_PREFIX}document`]: OFFICE.docx,
  [`${GOOGLE_PREFIX}spreadsheet`]: OFFICE.xlsx,
  [`${GOOGLE_PREFIX}presentation`]: OFFICE.pptx,
};

/** Types that are safe to show inline. SVG and HTML are excluded on purpose: they can carry script. */
export const PREVIEWABLE = new Set(["image/png", "image/jpeg", "image/gif", "image/webp", "application/pdf", "text/plain"]);

export function previewPlan(mimeType) {
  if (PREVIEWABLE.has(mimeType)) return { kind: "media", contentType: mimeType };
  if (EXPORT_FORMATS[mimeType]) return { kind: "export", contentType: "application/pdf", exportMime: "application/pdf" };
  return null;
}

/** Content-Disposition value that is safe against header injection and non-ASCII names. */
export function contentDisposition(disposition, name) {
  const clean = String(name || "download").replace(/[\u0000-\u001f\u007f"\\/]/g, "_").slice(0, 180);
  return `${disposition}; filename="${clean.replace(/[^\x20-\x7e]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(clean)}`;
}
