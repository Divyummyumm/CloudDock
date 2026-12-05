import test from "node:test";
import assert from "node:assert/strict";
import { FULL_SCOPE, READ_SCOPE, levelFromGranted, scopesFor } from "../src/lib/google-scopes.mjs";

test("read-only is requested by default and never includes full access", () => {
  assert.ok(scopesFor("read").includes(READ_SCOPE));
  assert.ok(!scopesFor("read").split(" ").includes(FULL_SCOPE));
});

test("full access is only requested when asked for", () => {
  assert.ok(scopesFor("full").split(" ").includes(FULL_SCOPE));
  assert.ok(!scopesFor("full").split(" ").includes(READ_SCOPE));
});

test("the granted level comes from what Google returned, not what was asked", () => {
  assert.equal(levelFromGranted(`openid email ${FULL_SCOPE}`), "full");
  assert.equal(levelFromGranted(`openid email ${READ_SCOPE}`), "read");
  assert.equal(levelFromGranted("openid email profile"), null);
  assert.equal(levelFromGranted(undefined), null);
});
