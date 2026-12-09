// Live integration checks against a running CloudNest. NOT part of `npm test`; run with `npm run test:integration`.
// Skipped unless CLOUDDOCK_TEST_URL is set (e.g. a staging URL). Cross-user checks additionally need two real session
// cookies from two different signed-in people: CLOUDDOCK_TEST_COOKIE_A / _B (copy the whole "name=value" pair).
import test from "node:test";
import assert from "node:assert/strict";

const base = process.env.CLOUDDOCK_TEST_URL?.replace(/\/$/, "");
const a = process.env.CLOUDDOCK_TEST_COOKIE_A, b = process.env.CLOUDDOCK_TEST_COOKIE_B;
const skip = !base && "CLOUDDOCK_TEST_URL not set";
const call = (path, init = {}) => fetch(`${base}${path}`, { redirect: "manual", ...init });
const post = (path, body, cookie) => call(path, { method: "POST", headers: { "Content-Type": "application/json", Origin: base, ...(cookie ? { Cookie: cookie } : {}) }, body: JSON.stringify(body) });

const READS = ["/api/auth/sessions", "/api/google/accounts", "/api/drive/files", "/api/drive/storage", "/api/drive/activity", "/api/admin/overview", "/api/drive/files/abc12345/download?accountId=abc12345", "/api/drive/files/abc12345/preview?accountId=abc12345"];

test("unauthenticated reads are refused", { skip }, async () => {
  for (const path of READS) { const r = await call(path); assert.ok([401, 403].includes(r.status), `${path} -> ${r.status}`); }
});
test("unauthenticated writes are refused", { skip }, async () => {
  for (const [path, body] of [["/api/drive/transfer", { fromAccountId: "aaaaaaaa", toAccountId: "bbbbbbbb", fileId: "x", mode: "move" }], ["/api/auth/logout", {}], ["/api/google/accounts/rotate-tokens", {}]]) {
    const r = await post(path, body); assert.ok([401, 403, 409].includes(r.status), `${path} -> ${r.status}`);
  }
});
test("cross-site writes are refused (no Origin header)", { skip }, async () => {
  const r = await call("/api/drive/transfer", { method: "POST", headers: { "Content-Type": "application/json", ...(a ? { Cookie: a } : {}) }, body: "{}" });
  assert.equal(r.status, 403);
});
test("security headers are present", { skip }, async () => {
  const r = await call("/login");
  for (const name of ["content-security-policy", "x-content-type-options", "x-frame-options", "referrer-policy", "permissions-policy"]) assert.ok(r.headers.get(name), name);
});
test("user A can't use user B's account IDs (needs two sessions and B's account id in CLOUDDOCK_TEST_ACCOUNT_B)", { skip: skip || (!a || !b || !process.env.CLOUDDOCK_TEST_ACCOUNT_B) && "cookies/account id not provided" }, async () => {
  const id = process.env.CLOUDDOCK_TEST_ACCOUNT_B;
  for (const path of [`/api/drive/files?accountId=${id}`, `/api/drive/storage?accountId=${id}`, `/api/drive/files/abc12345?accountId=${id}`]) {
    const r = await call(path, { headers: { Cookie: a } }); assert.equal(r.status, 404, path);
  }
  const t = await post("/api/drive/transfer", { fromAccountId: id, toAccountId: id.replace(/.$/, "x"), fileId: "abc12345", mode: "move" }, a);
  assert.ok([400, 404].includes(t.status), `transfer -> ${t.status}`);
});
