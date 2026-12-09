export const FOLDER_MIME = "application/vnd.google-apps.folder";

// Slice before escaping so the cut can never leave a dangling backslash.
export function escapeDriveValue(value) {
  return value.slice(0, 200).replace(/[\\']/g, "\\$&");
}

// "Documents" is a group of types rather than one: Google Docs, PDFs, Word/OpenDocument/RTF and plain text.
export const DOCUMENT_TYPES = [
  "application/vnd.google-apps.document",
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.oasis.opendocument.text",
  "application/rtf",
  "text/plain",
  "text/markdown",
];
export const DOCUMENTS_FILTER = "@documents";

export function buildListParams({ view = "all_files", folderId, q, mimeType, owner, sort = "modified" }) {
  const clauses = [`trashed = ${view === "trash" ? "true" : "false"}`];
  if (folderId) clauses.push(`'${escapeDriveValue(folderId)}' in parents`);
  if (q) clauses.push(`fullText contains '${escapeDriveValue(q)}'`);
  // Starred/shared are properties of the item itself, not of the children of a folder.
  if (!folderId && view === "starred") clauses.push("starred = true");
  if (!folderId && view === "shared_with_me") clauses.push("sharedWithMe = true");
  if (!folderId && view === "recent") clauses.push(`mimeType != '${FOLDER_MIME}'`);
  // Ownership: "me" is what I own; "others" is what someone else owns (shared with me).
  // sharedWithMe only describes top-level shares, so inside a folder "not mine" is used instead.
  if (owner === "me") clauses.push("'me' in owners");
  if (owner === "others") clauses.push(folderId ? "not 'me' in owners" : "sharedWithMe = true");
  if (mimeType === DOCUMENTS_FILTER) {
    clauses.push(`(${DOCUMENT_TYPES.map((type) => `mimeType = '${escapeDriveValue(type)}'`).join(" or ")})`);
  } else if (mimeType) {
    const prefix = mimeType.endsWith("/") ? mimeType : mimeType.endsWith("/*") ? mimeType.slice(0, -1) : null;
    clauses.push(prefix ? `mimeType contains '${escapeDriveValue(prefix)}'` : `mimeType = '${escapeDriveValue(mimeType)}'`);
  }
  // Google rejects orderBy on fullText queries; those come back ranked by relevance.
  const orderBy = q ? undefined
    : view === "recent" && !folderId ? "viewedByMeTime desc"
    : sort === "name" ? "folder,name_natural"
    : sort === "name_desc" ? "folder,name_natural desc"
    : sort === "size" ? "quotaBytesUsed desc"
    : sort === "size_asc" ? "quotaBytesUsed"
    : sort === "modified_asc" ? "modifiedTime"
    : "modifiedTime desc";
  return { q: clauses.join(" and "), orderBy };
}

export function mergeResults(lists, { view = "all_files", folderId, q, sort = "modified" }) {
  // Search: interleave so each account's best matches stay near the top.
  if (q) {
    const longest = Math.max(0, ...lists.map((list) => list.length));
    return Array.from({ length: longest }, (_, index) => lists.flatMap((list) => list[index] ? [list[index]] : [])).flat();
  }
  return lists.flat().sort(fileComparator({ view, folderId, sort }));
}

export function fileComparator({ view = "all_files", folderId, sort = "modified" }) {
  const time = (field) => (a, b) => (b[field] ?? "").localeCompare(a[field] ?? "");
  const folderFirst = (a, b) => Number(b.mimeType === FOLDER_MIME) - Number(a.mimeType === FOLDER_MIME);
  const bytes = (file) => Number(file.quotaBytesUsed ?? file.size ?? 0);
  if (view === "recent" && !folderId) return time("viewedByMeTime");
  // Names and sizes can be listed either way; folders always stay on top for names, like Drive does.
  if (sort === "name") return (a, b) => folderFirst(a, b) || (a.name ?? "").localeCompare(b.name ?? "", undefined, { numeric: true });
  if (sort === "name_desc") return (a, b) => folderFirst(a, b) || (b.name ?? "").localeCompare(a.name ?? "", undefined, { numeric: true });
  if (sort === "size") return (a, b) => bytes(b) - bytes(a);
  if (sort === "size_asc") return (a, b) => bytes(a) - bytes(b);
  if (sort === "modified_asc") return (a, b) => -time("modifiedTime")(a, b);
  return time("modifiedTime");
}
