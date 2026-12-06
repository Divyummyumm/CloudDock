"use client";

import { api } from "./api";

/** One file to upload plus the folders it sits in, relative to where it was dropped ("Photos", "2026" => Photos/2026). */
export type Dropped = { file: File; dir: string[] };
export type DropResult = { items: Dropped[]; emptyFolders: string[][]; skipped: number };

const MAX_FILES = 5000;
const JUNK = new Set([".ds_store", "thumbs.db", "desktop.ini"]);

const readFile = (entry: FileSystemFileEntry) => new Promise<File>((resolve, reject) => entry.file(resolve, reject));

async function readAll(reader: FileSystemDirectoryReader): Promise<FileSystemEntry[]> {
  const all: FileSystemEntry[] = [];
  // A directory reader hands back at most ~100 entries per call; keep asking until it returns nothing.
  for (;;) {
    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
    if (!batch.length) return all;
    all.push(...batch);
  }
}

async function walk(entry: FileSystemEntry, dir: string[], out: DropResult): Promise<void> {
  if (out.items.length >= MAX_FILES) { out.skipped += 1; return; }
  if (entry.isFile) {
    if (JUNK.has(entry.name.toLowerCase())) return;
    try { out.items.push({ file: await readFile(entry as FileSystemFileEntry), dir }); } catch { out.skipped += 1; }
    return;
  }
  if (!entry.isDirectory) return;
  const here = [...dir, entry.name];
  let children: FileSystemEntry[] = [];
  try { children = await readAll((entry as FileSystemDirectoryEntry).createReader()); } catch { out.skipped += 1; return; }
  if (!children.length) out.emptyFolders.push(here);
  for (const child of children) await walk(child, here, out);
}

/**
 * Reads what was dropped, including whole folders. The browser empties `dataTransfer` as soon as the drop handler
 * returns, so the entries are collected synchronously here and only then read asynchronously.
 */
export function readDrop(transfer: DataTransfer): Promise<DropResult> {
  const entries: FileSystemEntry[] = [];
  const loose: File[] = [];
  for (const item of Array.from(transfer.items ?? [])) {
    if (item.kind !== "file") continue;
    const entry = item.webkitGetAsEntry?.();
    if (entry) entries.push(entry);
    else { const file = item.getAsFile(); if (file) loose.push(file); }
  }
  if (!entries.length && !loose.length) loose.push(...Array.from(transfer.files));
  const out: DropResult = { items: loose.map((file) => ({ file, dir: [] })), emptyFolders: [], skipped: 0 };
  return (async () => { for (const entry of entries) await walk(entry, [], out); return out; })();
}

/** From an <input webkitdirectory> or a plain file picker. */
export function readFileList(files: FileList | File[]): DropResult {
  const items = [...files].filter((file) => !JUNK.has(file.name.toLowerCase())).map((file) => {
    const parts = (file.webkitRelativePath || "").split("/").filter(Boolean);
    return { file, dir: parts.slice(0, -1) };
  });
  return { items: items.slice(0, MAX_FILES), emptyFolders: [], skipped: Math.max(0, items.length - MAX_FILES) };
}

export type CreatedFolder = { id: string; name: string };

export async function createFolder(accountId: string, name: string, parentId?: string, reuseExisting = false): Promise<CreatedFolder> {
  const { file } = await api<{ file: CreatedFolder }>("/api/drive/files", { method: "POST", body: JSON.stringify({ accountId, name, ...(parentId ? { parentId } : {}), ...(reuseExisting ? { reuseExisting: true } : {}) }) });
  return file;
}

/**
 * Makes sure Photos/2026/Trip exists under `base`, creating only what is missing, and returns the innermost folder's id.
 * Promises are cached so parallel uploads into the same folder create it once.
 */
export function ensureFolders(cache: Map<string, Promise<string>>, accountId: string, base: string | undefined, path: string[]): Promise<string> {
  let parent: Promise<string | undefined> = Promise.resolve(base);
  const walked: string[] = [];
  for (const name of path) {
    walked.push(name);
    const key = `${accountId}|${base ?? "root"}|${walked.join("\u0000")}`;
    const before = parent;
    let next = cache.get(key);
    if (!next) {
      next = before.then((parentId) => createFolder(accountId, name, parentId, true).then((folder) => folder.id));
      cache.set(key, next);
      next.catch(() => cache.delete(key));
    }
    parent = next;
  }
  return parent as Promise<string>;
}
