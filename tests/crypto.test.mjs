import test from "node:test";
import assert from "node:assert/strict";
import { decryptAesGcm, encryptAesGcm, hashSecret, safeEqual } from "../src/lib/crypto-core.mjs";

const key = Buffer.from("qVw-MgpeTnCjwYGTT5g_iDpdOeGcpdWj6l_9V9VN-Sw", "base64url");

test("AES-256-GCM round-trips opaque OAuth tokens", () => {
  const encrypted = encryptAesGcm("refresh-token-value", key);
  assert.equal(decryptAesGcm(encrypted, key), "refresh-token-value");
  assert.notEqual(encrypted, "refresh-token-value");
});

test("AES-256-GCM uses a fresh nonce and detects tampering", () => {
  const first = encryptAesGcm("token", key);
  const second = encryptAesGcm("token", key);
  assert.notEqual(first, second);
  const parts = first.split(".");
  // Flip a whole byte: changing only the last base64 character can alter unused padding bits and leave the bytes identical.
  const bytes = Buffer.from(parts[3], "base64url"); bytes[0] ^= 1; parts[3] = bytes.toString("base64url");
  assert.throws(() => decryptAesGcm(parts.join("."), key));
});

test("session identifiers are one-way hashed and compared safely", () => {
  assert.equal(hashSecret("random-session-id").length, 64);
  assert.notEqual(hashSecret("random-session-id"), "random-session-id");
  assert.equal(safeEqual("same-value", "same-value"), true);
  assert.equal(safeEqual("same-value", "other-value"), false);
});
