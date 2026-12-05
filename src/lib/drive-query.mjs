export const FOLDER_MIME = "application/vnd.google-apps.folder";

// Slice before escaping so the cut can never leave a dangling backslash.
export function escapeDriveValue(value) {
  return value.slice(0, 200).replace(/[\\']/g, "\\$&");
}

export function buildListParams({ view = "all_files", folderId, q, mimeType, sort = "modified" }) {
  const clauses = [`trashed = ${view === "trash" ? "true" : "false"}`];
  if (folderId) clauses.push(`'${escapeDriveValue(folderId)}' in parents`);
  if (q) clauses.push(`fullText contains '${escapeDriveValue(q)}'`);
  // Starred/shared are properties of the item itself, not of the children of a folder.
  if (!folderId && view === "starred") clauses.push("starred = true");
  if (!folderId && view === "shared_with_me") clauses.push("sharedWithMe = true");
  if (!folderId && view === "recent") clauses.push(`mimeType != '${FOLDER_MIME}'`);
  if (mimeType) {
    const prefix = mimeType.endsWith("/") ? mimeType : mimeType.endsWith("/*") ? mimeType.slice(0, -1) : null;
    clauses.push(prefix ? `mimeType contains '${escapeDriveValue(prefix)}'` : `mimeType = '${escapeDriveValue(mimeType)}'`);
  }
  // Google rejects orderBy on fullText queries; those come back ranked by relevance.
  const orderBy = q ? undefined
    : view === "recent" && !folderId ? "viewedByMeTime desc"
    : sort === "name" ? "folder,name_natural"
    : sort === "size" ? "quotaBytesUsed desc"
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
  if (view === "recent" && !folderId) return time("viewedByMeTime");
  if (sort === "name") return (a, b) => Number(b.mimeType === FOLDER_MIME) - Number(a.mimeType === FOLDER_MIME) || (a.name ?? "").localeCompare(b.name ?? "", undefined, { numeric: true });
  if (sort === "size") return (a, b) => Number(b.quotaBytesUsed ?? b.size ?? 0) - Number(a.quotaBytesUsed ?? a.size ?? 0);
  return time("modifiedTime");
}
