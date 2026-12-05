import test from "node:test";
import assert from "node:assert/strict";
import { clientAddress, createRateLimiter } from "../src/lib/rate-limit-core.mjs";

const h = (obj) => new Headers(obj);

test("behind one proxy the address is the last X-Forwarded-For entry, so a forged leading entry is ignored", () => {
  assert.equal(clientAddress(h({ "x-forwarded-for": "6.6.6.6, 203.0.113.9" }), 1), "203.0.113.9");
  assert.equal(clientAddress(h({ "x-forwarded-for": "203.0.113.9" }), 1), "203.0.113.9");
});
test("two trusted hops skip the inner proxy", () => {
  assert.equal(clientAddress(h({ "x-forwarded-for": "6.6.6.6, 203.0.113.9, 10.0.0.2" }), 2), "203.0.113.9");
});
test("with zero trusted hops headers are ignored entirely", () => {
  assert.equal(clientAddress(h({ "x-forwarded-for": "1.2.3.4", "x-real-ip": "1.2.3.4" }), 0), "direct");
});
test("garbage addresses can't create unbounded bucket keys", () => {
  assert.equal(clientAddress(h({ "x-forwarded-for": "<script>" }), 1), "unknown");
  assert.equal(clientAddress(h({ "x-forwarded-for": "a".repeat(500) }), 1), "unknown");
  assert.equal(clientAddress(h({}), 1), "unknown");
  assert.equal(clientAddress(h({ "x-forwarded-for": "2001:db8::1" }), 1), "2001:db8::1");
});
test("limit is enforced per key and resets after the window", () => {
  let now = 1000; const l = createRateLimiter({ now: () => now });
  for (let i = 0; i < 3; i++) assert.equal(l.hit("login:a", 3, 60_000), false);
  assert.equal(l.hit("login:a", 3, 60_000), true);
  assert.equal(l.hit("login:b", 3, 60_000), false, "other callers are unaffected");
  now += 60_001;
  assert.equal(l.hit("login:a", 3, 60_000), false);
});
test("the table stays bounded under a flood of distinct keys", () => {
  const l = createRateLimiter({ maxEntries: 100 });
  for (let i = 0; i < 5000; i++) l.hit(`k${i}`, 5, 60_000);
  assert.ok(l.size() <= 101);
});
