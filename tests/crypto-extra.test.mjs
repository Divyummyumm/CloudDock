import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { decryptAesGcm, encryptAesGcm } from "../src/lib/crypto-core.mjs";

const key = randomBytes(32);
test("ciphertext carries a version prefix and a 12-byte nonce and 16-byte tag", () => {
  const [version, nonce, tag] = encryptAesGcm("x", key).split(".");
  assert.equal(version, "v1"); assert.equal(Buffer.from(nonce, "base64url").length, 12); assert.equal(Buffer.from(tag, "base64url").length, 16);
});
test("10,000 encryptions never reuse a nonce", () => {
  const nonces = new Set(); for (let i = 0; i < 10_000; i++) nonces.add(encryptAesGcm("t", key).split(".")[1]); assert.equal(nonces.size, 10_000);
});
test("a different key can't decrypt", () => assert.throws(() => decryptAesGcm(encryptAesGcm("secret", key), randomBytes(32))));
test("every part of the payload is authenticated: nonce, tag and ciphertext tampering all fail", () => {
  const parts = encryptAesGcm("secret-token", key).split(".");
  for (const index of [1, 2, 3]) {
    const bytes = Buffer.from(parts[index], "base64url"); bytes[0] ^= 1;
    const copy = [...parts]; copy[index] = bytes.toString("base64url");
    assert.throws(() => decryptAesGcm(copy.join("."), key), undefined, `part ${index}`);
  }
});
test("unknown versions, malformed payloads and wrong key sizes are rejected", () => {
  const good = encryptAesGcm("t", key);
  assert.throws(() => decryptAesGcm(good.replace(/^v1/, "v2"), key));
  assert.throws(() => decryptAesGcm(`${good}.extra`, key));
  assert.throws(() => decryptAesGcm("v1.a.b", key));
  assert.throws(() => decryptAesGcm("", key));
  assert.throws(() => encryptAesGcm("t", randomBytes(16)));
  assert.throws(() => decryptAesGcm(good, "not a buffer"));
});
test("truncated tags (forgery attempts with short tags) are rejected", () => {
  const parts = encryptAesGcm("t", key).split("."); parts[2] = Buffer.from(parts[2], "base64url").subarray(0, 4).toString("base64url");
  assert.throws(() => decryptAesGcm(parts.join("."), key));
});
test("unicode round-trips", () => assert.equal(decryptAesGcm(encryptAesGcm("tökén-🔑", key), key), "tökén-🔑"));
