import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { productionEnvProblems } from "../src/lib/env-core.mjs";

const good = () => ({
  DATABASE_URL: "mysql://clouddock:S3curePassw0rd@mariadb:3306/clouddock", APP_URL: "https://drive.example.com",
  DISCORD_CLIENT_ID: "123456789012345678", DISCORD_CLIENT_SECRET: "d".repeat(40), DISCORD_ADMIN_USER_IDS: "123456789012345678",
  GOOGLE_CLIENT_ID: "abc.apps.googleusercontent.com", GOOGLE_CLIENT_SECRET: "g".repeat(40), TOKEN_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
});

test("a complete production configuration has no problems", () => assert.deepEqual(productionEnvProblems(good()), []));
test("every required variable is reported when missing", () => {
  for (const name of Object.keys(good())) { const env = good(); delete env[name]; assert.ok(productionEnvProblems(env).some((p) => p.startsWith(name)), name); }
});
test("an empty environment lists all problems", () => assert.ok(productionEnvProblems({}).length >= 8));
test("placeholders from .env.example are rejected", () => {
  const env = good(); env.TOKEN_ENCRYPTION_KEY = "REPLACE_WITH_BASE64_32_BYTE_KEY"; env.GOOGLE_CLIENT_ID = "replace-with-google-client-id";
  const problems = productionEnvProblems(env);
  assert.ok(problems.some((p) => p.startsWith("TOKEN_ENCRYPTION_KEY"))); assert.ok(problems.some((p) => p.startsWith("GOOGLE_CLIENT_ID")));
});
test("encryption key must be exactly 32 bytes of base64 and not trivially weak", () => {
  for (const bad of [randomBytes(16).toString("base64"), randomBytes(33).toString("base64"), "not base64!!", Buffer.alloc(32).toString("base64"), Buffer.alloc(32, 7).toString("base64")]) {
    const env = good(); env.TOKEN_ENCRYPTION_KEY = bad; assert.ok(productionEnvProblems(env).length > 0, bad);
  }
});
test("previous key must be valid and different from the current one", () => {
  const env = good(); env.TOKEN_ENCRYPTION_KEY_PREVIOUS = env.TOKEN_ENCRYPTION_KEY; assert.ok(productionEnvProblems(env).some((p) => p.includes("must differ")));
  env.TOKEN_ENCRYPTION_KEY_PREVIOUS = "short"; assert.ok(productionEnvProblems(env).length > 0);
  env.TOKEN_ENCRYPTION_KEY_PREVIOUS = randomBytes(32).toString("base64"); assert.deepEqual(productionEnvProblems(env), []);
});
test("APP_URL must be a plain HTTPS origin; admin IDs must be Discord snowflakes", () => {
  for (const url of ["http://drive.example.com", "https://drive.example.com/app", "https://drive.example.com/?x=1", "nonsense"]) { const env = good(); env.APP_URL = url; assert.ok(productionEnvProblems(env).length > 0, url); }
  const env = good(); env.DISCORD_ADMIN_USER_IDS = "alice"; assert.ok(productionEnvProblems(env).some((p) => p.startsWith("DISCORD_ADMIN_USER_IDS")));
});
test("messages never echo secret values", () => {
  const env = good(); env.TOKEN_ENCRYPTION_KEY = "supersecretvalue-not-valid"; env.DISCORD_CLIENT_SECRET = "tiny";
  const text = productionEnvProblems(env).join(" "); assert.ok(!text.includes("supersecretvalue")); assert.ok(!text.includes("tiny"));
});
