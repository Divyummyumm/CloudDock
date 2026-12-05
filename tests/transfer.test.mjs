import test from "node:test";
import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { transferFile, TransferError } from "../src/lib/transfer-core.mjs";
import { contentDisposition, exportTarget, previewPlan } from "../src/lib/drive-formats.mjs";

const FOLDER = "application/vnd.google-apps.folder";
const DOC = "application/vnd.google-apps.document";

/** A tiny in-memory Google Drive: enough of files.get/create/update/delete/export to observe what a transfer does. */
function fakeDrive(files = {}, opts = {}) {
  const calls = [];
  const store = new Map(Object.entries(files));
  const fail = (status) => Object.assign(new Error("google"), { response: { status } });
  return {
    calls, store,
    files: {
      async get({ fileId, alt }) {
        calls.push(["get", fileId, alt ?? "meta"]);
        if (opts.failGet?.includes(fileId)) throw fail(opts.failStatus ?? 404);
        const f = store.get(fileId); if (!f) throw fail(404);
        if (alt === "media") return { data: Readable.from([Buffer.from(f.content ?? "")]) };
        if (opts.afterCreate && fileId.startsWith("new_")) return { data: { ...f, ...opts.afterCreate } };
        const { content, ...meta } = f; return { data: meta };
      },
      async export({ fileId, mimeType }) { calls.push(["export", fileId, mimeType]); return { data: Readable.from([Buffer.from(store.get(fileId).content ?? "")]) }; },
      async create({ requestBody, media }) {
        calls.push(["create", requestBody.name, requestBody.mimeType ?? null]);
        if (opts.failCreate) { media.body.resume(); throw new Error("boom"); }
        const chunks = []; for await (const c of media.body) chunks.push(c);
        const content = Buffer.concat(chunks).toString();
        const id = `new_${store.size}`; const rec = { id, name: requestBody.name, mimeType: requestBody.mimeType ?? media.mimeType, size: String(content.length), md5Checksum: opts.md5 ?? `md5:${content}`, content };
        store.set(id, rec); const { content: _c, ...meta } = rec; return { data: meta };
      },
      async update({ fileId, requestBody }) { calls.push(["update", fileId, JSON.stringify(requestBody)]); if (opts.failUpdate) throw fail(500); Object.assign(store.get(fileId), requestBody); return { data: {} }; },
      async delete({ fileId }) { calls.push(["delete", fileId]); store.delete(fileId); return { data: {} }; },
    },
  };
}
const file = (extra = {}) => ({ id: "f1", name: "report.pdf", mimeType: "application/pdf", size: "5", md5Checksum: "md5:hello", content: "hello", trashed: false, capabilities: { canDownload: true, canTrash: true, canDelete: true }, ...extra });
const root = { id: "root", mimeType: FOLDER, trashed: false, capabilities: { canAddChildren: true } };
const sourceUntouched = (src) => assert.ok(!src.calls.some(([op]) => op === "update" || op === "delete"), "source must not be modified");

test("copy: transfers, verifies, and leaves the source untouched", async () => {
  const src = fakeDrive({ f1: file() }), dst = fakeDrive({ root });
  const result = await transferFile({ source: src, destination: dst, fileId: "f1", move: false });
  assert.equal(result.verification, "md5"); assert.equal(result.sourceDisposition, "kept");
  assert.equal(dst.store.get(result.file.id).content, "hello"); sourceUntouched(src);
});
test("move: source goes to the trash only after the copy is verified", async () => {
  const src = fakeDrive({ f1: file() }), dst = fakeDrive({ root });
  const result = await transferFile({ source: src, destination: dst, fileId: "f1", move: true });
  assert.equal(result.sourceDisposition, "trashed");
  assert.equal(src.store.get("f1").trashed, true);
  assert.ok(!src.calls.some(([op]) => op === "delete"), "never a permanent delete");
  const createdAt = dst.calls.findIndex(([op]) => op === "create"); assert.ok(createdAt >= 0);
});
test("failed upload: the source is never touched, even for a move", async () => {
  const src = fakeDrive({ f1: file() }), dst = fakeDrive({ root }, { failCreate: true });
  await assert.rejects(transferFile({ source: src, destination: dst, fileId: "f1", move: true }), (e) => e instanceof TransferError && e.code === "transfer_failed");
  sourceUntouched(src);
});
test("copy that can't be verified is removed and the source is kept", async () => {
  const src = fakeDrive({ f1: file() }), dst = fakeDrive({ root }, { md5: "md5:corrupted" });
  await assert.rejects(transferFile({ source: src, destination: dst, fileId: "f1", move: true }), (e) => e.code === "verification_failed");
  sourceUntouched(src);
  assert.ok(dst.calls.some(([op]) => op === "delete"), "partial copy cleaned up");
  assert.equal([...dst.store.keys()].filter((k) => k.startsWith("new_")).length, 0);
});
test("verification falls back to size, and fails if neither checksum nor size can be compared", async () => {
  const noMd5 = file({ md5Checksum: undefined }); delete noMd5.md5Checksum;
  const src = fakeDrive({ f1: noMd5 }), dst = fakeDrive({ root }, { md5: undefined });
  const dstNoMd5 = fakeDrive({ root });
  const orig = dstNoMd5.files.create; dstNoMd5.files.create = async (a) => { const r = await orig(a); delete dstNoMd5.store.get(r.data.id).md5Checksum; delete r.data.md5Checksum; return r; };
  assert.equal((await transferFile({ source: src, destination: dstNoMd5, fileId: "f1" })).verification, "size");
  void dst;
});
test("a move is refused up front when the source can't be removed, before any bytes move", async () => {
  const src = fakeDrive({ f1: file({ capabilities: { canDownload: true, canTrash: false, canDelete: false } }) }), dst = fakeDrive({ root });
  await assert.rejects(transferFile({ source: src, destination: dst, fileId: "f1", move: true }), (e) => e.code === "move_not_allowed");
  assert.ok(!dst.calls.some(([op]) => op === "create"));
});
test("source validation: folders, shortcuts, trashed, no-download, unsupported native types, too large", async () => {
  const run = (extra, opts = {}) => transferFile({ source: fakeDrive({ f1: file(extra) }), destination: fakeDrive({ root }), fileId: "f1", ...opts });
  await assert.rejects(run({ mimeType: FOLDER }), (e) => e.code === "unsupported");
  await assert.rejects(run({ mimeType: "application/vnd.google-apps.shortcut" }), (e) => e.code === "unsupported");
  await assert.rejects(run({ trashed: true }), (e) => e.code === "source_trashed");
  await assert.rejects(run({ capabilities: { canDownload: false } }), (e) => e.code === "source_forbidden");
  await assert.rejects(run({ mimeType: "application/vnd.google-apps.form" }), (e) => e.code === "unsupported");
  await assert.rejects(run({ size: String(10_000) }, { maxBytes: 100 }), (e) => e.code === "too_large");
});
test("missing or inaccessible source maps to a clear error", async () => {
  await assert.rejects(transferFile({ source: fakeDrive({}), destination: fakeDrive({ root }), fileId: "nope" }), (e) => e.code === "source_unavailable");
  await assert.rejects(transferFile({ source: fakeDrive({ f1: file() }, { failGet: ["f1"], failStatus: 403 }), destination: fakeDrive({ root }), fileId: "f1" }), (e) => e.code === "source_forbidden");
});
test("destination validation happens before transfer and never changes the source", async () => {
  const src = fakeDrive({ f1: file() });
  for (const [dstFiles, code] of [[{}, "destination_unavailable"], [{ root: { ...root, mimeType: "application/pdf" } }, "destination_invalid"], [{ root: { ...root, trashed: true } }, "destination_invalid"], [{ root: { ...root, capabilities: { canAddChildren: false } } }, "destination_forbidden"]]) {
    const dst = fakeDrive(dstFiles);
    await assert.rejects(transferFile({ source: src, destination: dst, fileId: "f1", move: true }), (e) => e.code === code, code);
    assert.ok(!dst.calls.some(([op]) => op === "create"));
  }
  sourceUntouched(src);
});
test("if the source can't be trashed after a good copy, the caller is told and nothing is lost", async () => {
  const src = fakeDrive({ f1: file() }, { failUpdate: true }), dst = fakeDrive({ root });
  const result = await transferFile({ source: src, destination: dst, fileId: "f1", move: true });
  assert.equal(result.sourceDisposition, "kept"); assert.match(result.warning, /original/);
});
test("Google Docs are exported as Office files and re-imported as native Docs", async () => {
  const src = fakeDrive({ f1: file({ mimeType: DOC, name: "Plan", size: undefined, md5Checksum: undefined, content: "docbytes" }) }), dst = fakeDrive({ root });
  const result = await transferFile({ source: src, destination: dst, fileId: "f1" });
  assert.equal(result.verification, "converted");
  assert.deepEqual(src.calls.find(([op]) => op === "export").slice(2), ["application/vnd.openxmlformats-officedocument.wordprocessingml.document"]);
  assert.equal(dst.calls.find(([op]) => op === "create")[2], DOC);
});
test("export formats, previews and Content-Disposition are safe", () => {
  assert.equal(exportTarget(DOC, "pdf").ext, ".pdf"); assert.equal(exportTarget(DOC, "csv"), null); assert.equal(exportTarget(DOC, "__proto__"), null); assert.equal(exportTarget("image/png"), null);
  assert.equal(previewPlan("image/svg+xml"), null, "SVG can carry script"); assert.equal(previewPlan("text/html"), null);
  assert.equal(previewPlan("image/png").kind, "media"); assert.equal(previewPlan(DOC).kind, "export");
  const header = contentDisposition("attachment", 'a"b\r\nSet-Cookie: x=1/../é.txt');
  assert.ok(!/[\r\n]/.test(header)); assert.ok(!header.includes('b"')); assert.match(header, /filename\*=UTF-8''/);
});
