import test from "node:test";
import assert from "node:assert/strict";
import { checkUploadHead, sanitizeFileName, sniffType } from "../src/lib/upload-core.mjs";

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const PDF = Buffer.from("%PDF-1.7\n");
const ZIP = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0, 0]);
const EXE = Buffer.from([0x4d, 0x5a, 0x90, 0]);
const ELF = Buffer.from([0x7f, 0x45, 0x4c, 0x46, 2, 1]);

test("file names lose path traversal, separators, control and bidi characters", () => {
  assert.equal(sanitizeFileName("../../etc/passwd"), "_.._etc_passwd");
  assert.equal(sanitizeFileName("a\\b/c.txt"), "a_b_c.txt");
  assert.equal(sanitizeFileName("evil‮gnp.exe"), "evilgnp.exe");
  assert.equal(sanitizeFileName("line\nbreak\u0000.txt"), "linebreak.txt");
  assert.equal(sanitizeFileName("   "), "upload");
  assert.equal(sanitizeFileName("..."), "upload");
  assert.equal(sanitizeFileName("CON.txt"), "_CON.txt");
  assert.equal(sanitizeFileName("report: final?.pdf"), "report_ final_.pdf");
});
test("long names are shortened but keep their extension", () => {
  const name = sanitizeFileName(`${"a".repeat(400)}.pdf`);
  assert.equal(name.length, 255); assert.ok(name.endsWith(".pdf"));
});
test("content sniffing recognises common signatures", () => {
  assert.equal(sniffType(PNG), "image/png"); assert.equal(sniffType(PDF), "application/pdf"); assert.equal(sniffType(ZIP), "application/zip");
  assert.equal(sniffType(Buffer.from("hello world")), null);
});
test("declared image/pdf types must match the bytes", () => {
  assert.deepEqual(checkUploadHead("image/png", PNG), { ok: true, mimeType: "image/png" });
  assert.equal(checkUploadHead("image/png", PDF).ok, false);
  assert.equal(checkUploadHead("application/pdf", Buffer.from("<html><script>")).ok, false);
  assert.equal(checkUploadHead("image/jpeg", PNG).ok, false);
});
test("Office files must really be zip containers", () => {
  const docx = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  assert.equal(checkUploadHead(docx, ZIP).ok, true);
  assert.equal(checkUploadHead(docx, Buffer.from("not a zip")).ok, false);
});
test("a generic type is replaced by what the content really is", () => {
  assert.deepEqual(checkUploadHead("application/octet-stream", PNG), { ok: true, mimeType: "image/png" });
  assert.deepEqual(checkUploadHead("", PDF), { ok: true, mimeType: "application/pdf" });
});
test("an image or PDF can't be uploaded under a script-capable type", () => {
  assert.equal(checkUploadHead("text/html", PNG).ok, false);
  assert.equal(checkUploadHead("image/svg+xml", PDF).ok, false);
});
test("executables are refused by default whatever they claim to be, and allowed only when switched off", () => {
  assert.deepEqual(checkUploadHead("image/png", EXE), { ok: false, reason: "executable" });
  assert.deepEqual(checkUploadHead("text/plain", ELF), { ok: false, reason: "executable" });
  assert.equal(checkUploadHead("application/octet-stream", EXE, { blockExecutables: false }).ok, true);
});
test("plain text and unknown content pass; malformed type headers don't", () => {
  assert.deepEqual(checkUploadHead("text/plain; charset=utf-8", Buffer.from("hi")), { ok: true, mimeType: "text/plain" });
  assert.equal(checkUploadHead("text/plain\r\nX-Evil: 1", Buffer.from("hi")).ok, false);
  assert.equal(checkUploadHead("nonsense", Buffer.from("hi")).ok, false);
  assert.equal(checkUploadHead("application/octet-stream", Buffer.alloc(0)).ok, true, "empty file");
});
