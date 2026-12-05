import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { callbackMatches, consumeState, newState, oauthCookieName, wellFormedState } from "../src/lib/oauth-core.mjs";

const sha = (v) => createHash("sha256").update(v).digest("hex");
function memoryStore() {
  const rows = new Map();
  return {
    rows,
    add(state, extra = {}) { rows.set(sha(state), { id: `id_${rows.size}`, provider: "discord", userId: null, expiresAt: new Date(Date.now() + 60_000), ...extra }); },
    async find(hash) { return rows.get(hash) ?? null; },
    async removeIfPresent(id, hash) { const row = rows.get(hash); if (!row || row.id !== id) return false; rows.delete(hash); return true; },
  };
}

test("states are 43-char base64url from 32 random bytes and never repeat", () => {
  const seen = new Set();
  for (let i = 0; i < 500; i++) { const s = newState(); assert.ok(wellFormedState(s)); seen.add(s); }
  assert.equal(seen.size, 500);
});

test("a valid state bound to this browser's cookie is accepted exactly once (replay is refused)", async () => {
  const store = memoryStore(); const state = newState(); store.add(state);
  assert.equal(await consumeState(store, { state, cookie: state, provider: "discord" }), true);
  assert.equal(await consumeState(store, { state, cookie: state, provider: "discord" }), false);
});

test("two concurrent callbacks with the same state: only one wins", async () => {
  const store = memoryStore(); const state = newState(); store.add(state);
  const results = await Promise.all([1, 2, 3].map(() => consumeState(store, { state, cookie: state, provider: "discord" })));
  assert.equal(results.filter(Boolean).length, 1);
});

test("invalid states are refused: malformed, unknown, missing or mismatched cookie", async () => {
  const store = memoryStore(); const state = newState(); store.add(state);
  for (const bad of [undefined, null, "", "short", "x".repeat(200), `${state}!`]) assert.equal(await consumeState(store, { state: bad, cookie: bad, provider: "discord" }), false);
  assert.equal(await consumeState(store, { state, cookie: undefined, provider: "discord" }), false);
  assert.equal(await consumeState(store, { state, cookie: newState(), provider: "discord" }), false, "state from a different browser");
  const unknown = newState();
  assert.equal(await consumeState(store, { state: unknown, cookie: unknown, provider: "discord" }), false);
  assert.equal(store.rows.size, 1, "failed attempts must not consume the real state");
});

test("a Discord state can't complete a Google callback, and vice versa", async () => {
  const store = memoryStore(); const state = newState(); store.add(state, { provider: "discord" });
  assert.equal(await consumeState(store, { state, cookie: state, provider: "google", userId: "u1" }), false);
  assert.equal(await consumeState(store, { state, cookie: state, provider: "discord" }), true);
});

test("a Google state is bound to the signed-in CloudDock user", async () => {
  const store = memoryStore(); const state = newState(); store.add(state, { provider: "google", userId: "alice" });
  assert.equal(await consumeState(store, { state, cookie: state, provider: "google", userId: "bob" }), false);
  assert.equal(await consumeState(store, { state, cookie: state, provider: "google", userId: null }), false);
  assert.equal(await consumeState(store, { state, cookie: state, provider: "google", userId: "alice" }), true);
});

test("expired states are refused and removed", async () => {
  const store = memoryStore(); const state = newState(); store.add(state, { expiresAt: new Date(Date.now() - 1) });
  assert.equal(await consumeState(store, { state, cookie: state, provider: "discord" }), false);
  assert.equal(store.rows.size, 0);
});

test("parallel Discord and Google flows use different cookies so neither overwrites the other", () => {
  assert.notEqual(oauthCookieName("discord", true), oauthCookieName("google", true));
  assert.equal(oauthCookieName("google", true), "__Host-clouddock_oauth_google");
  assert.equal(oauthCookieName("discord", false), "clouddock_oauth_discord");
  assert.throws(() => oauthCookieName("github", true));
});

test("callback URL must be exactly the configured origin and path", () => {
  const origin = "https://drive.example.com";
  assert.equal(callbackMatches("https://drive.example.com/api/auth/google/callback", origin, "google"), true);
  for (const bad of ["http://drive.example.com/api/auth/google/callback", "https://evil.example.com/api/auth/google/callback", "https://drive.example.com/api/auth/google/callback/..", "https://drive.example.com/api/auth/discord/callback", "https://drive.example.com/api/auth/google/callback?x=1", "https://user@drive.example.com/api/auth/google/callback", "not a url"]) assert.equal(callbackMatches(bad, origin, "google"), false, bad);
});
