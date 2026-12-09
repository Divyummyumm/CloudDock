import test from "node:test";
import assert from "node:assert/strict";
import { buildListParams, escapeDriveValue, mergeResults } from "../src/lib/drive-query.mjs";

test("search never sends orderBy, which Google rejects for fullText", () => {
  assert.equal(buildListParams({ q: "report", sort: "name" }).orderBy, undefined);
});

test("type prefixes such as image/ use contains", () => {
  assert.match(buildListParams({ mimeType: "image/" }).q, /mimeType contains 'image\/'/);
  assert.match(buildListParams({ mimeType: "application/pdf" }).q, /mimeType = 'application\/pdf'/);
});

test("folders opened from Starred or Shared list all their children", () => {
  for (const view of ["starred", "shared_with_me"]) {
    assert.equal(buildListParams({ view, folderId: "abc" }).q, "trashed = false and 'abc' in parents");
  }
});

test("sort choice is sent to Google, not applied to one page only", () => {
  assert.equal(buildListParams({ sort: "size" }).orderBy, "quotaBytesUsed desc");
  assert.equal(buildListParams({ sort: "modified" }).orderBy, "modifiedTime desc");
});

test("escaping cannot leave a trailing backslash", () => {
  const escaped = escapeDriveValue(`${"a".repeat(199)}'tail`);
  assert.ok(escaped.endsWith("\\'"));
});

test("search results from several accounts are interleaved by rank", () => {
  const merged = mergeResults([[{ name: "a1" }, { name: "a2" }], [{ name: "b1" }]], { q: "x" });
  assert.deepEqual(merged.map((file) => file.name), ["a1", "b1", "a2"]);
});

test("owner filter: mine, and shared with me (top level vs inside a folder)", () => {
  assert.match(buildListParams({ owner: "me" }).q, /'me' in owners/);
  assert.match(buildListParams({ owner: "others" }).q, /sharedWithMe = true/);
  // sharedWithMe only describes top-level shares, so a folder falls back to "not mine".
  const inside = buildListParams({ owner: "others", folderId: "abc" }).q;
  assert.match(inside, /not 'me' in owners/);
  assert.doesNotMatch(inside, /sharedWithMe/);
});

test("no owner filter leaves the query unchanged", () => {
  assert.equal(buildListParams({ folderId: "abc" }).q, "trashed = false and 'abc' in parents");
});

test("Documents groups Docs, PDF, Word and text into one OR clause", () => {
  const q = buildListParams({ mimeType: "@documents" }).q;
  assert.match(q, /\(mimeType = 'application\/vnd\.google-apps\.document' or mimeType = 'application\/pdf'/);
  assert.match(q, /wordprocessingml\.document'/);
  assert.doesNotMatch(q, /contains/);
});

test("sort can run either way and is sent to Google", () => {
  assert.equal(buildListParams({ sort: "modified_asc" }).orderBy, "modifiedTime");
  assert.equal(buildListParams({ sort: "name_desc" }).orderBy, "folder,name_natural desc");
  assert.equal(buildListParams({ sort: "size_asc" }).orderBy, "quotaBytesUsed");
});

test("client-side merge follows the same direction, folders first for names", () => {
  const a = { name: "a", mimeType: "text/plain", modifiedTime: "2026-01-01", size: "5" };
  const b = { name: "b", mimeType: "text/plain", modifiedTime: "2026-02-01", size: "9" };
  const dir = { name: "z", mimeType: "application/vnd.google-apps.folder", modifiedTime: "2025-01-01" };
  const names = (sort) => mergeResults([[a, b, dir]], { sort }).map((file) => file.name);
  assert.deepEqual(names("name"), ["z", "a", "b"]);
  assert.deepEqual(names("name_desc"), ["z", "b", "a"]);
  assert.deepEqual(names("modified"), ["b", "a", "z"]);
  assert.deepEqual(names("modified_asc"), ["z", "a", "b"]);
  assert.deepEqual(names("size").slice(0, 2), ["b", "a"]);
  assert.deepEqual(names("size_asc").slice(-2), ["a", "b"]);
});
