import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from "node:crypto";

export function hashSecret(value) {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

export function safeEqual(left, right) {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function encryptAesGcm(plaintext, key) {
  if (!Buffer.isBuffer(key) || key.length !== 32) throw new Error("AES-256-GCM requires a 32-byte key");
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, nonce);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return `v1.${nonce.toString("base64url")}.${cipher.getAuthTag().toString("base64url")}.${ciphertext.toString("base64url")}`;
}

export function decryptAesGcm(payload, key) {
  if (!Buffer.isBuffer(key) || key.length !== 32) throw new Error("AES-256-GCM requires a 32-byte key");
  const [version, noncePart, tagPart, ciphertextPart, extra] = payload.split(".");
  if (version !== "v1" || !noncePart || !tagPart || !ciphertextPart || extra) throw new Error("Unsupported encrypted token format");
  const nonce = Buffer.from(noncePart, "base64url");
  const tag = Buffer.from(tagPart, "base64url");
  if (nonce.length !== 12 || tag.length !== 16) throw new Error("Invalid encrypted token format");
  const decipher = createDecipheriv("aes-256-gcm", key, nonce);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(Buffer.from(ciphertextPart, "base64url")), decipher.final()]).toString("utf8");
}
