// Runs before `npm run dev`. Warns (does not block) about the usual first-run problems.
import { existsSync, readFileSync } from "node:fs";

if (!existsSync(".env")) {
  console.warn("\n  [clouddock] No .env file found. The page will load, but sign-in and drives need it.");
  console.warn("  Fix:  copy .env.example to .env  and fill in the values (see README).\n");
} else {
  const text = readFileSync(".env", "utf8");
  const missing = ["DATABASE_URL", "TOKEN_ENCRYPTION_KEY", "APP_URL"].filter(
    (k) => !new RegExp(`^${k}=.+`, "m").test(text),
  );
  if (missing.length) console.warn(`\n  [clouddock] .env is missing: ${missing.join(", ")}\n`);
}
