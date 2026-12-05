// Production configuration check. Returns a list of problems; empty means the configuration is acceptable.
// Messages name variables only and never echo their values.

const PLACEHOLDER = /^(change-me|your-|replace-|placeholder)/i;
const REQUIRED = ["DATABASE_URL", "APP_URL", "DISCORD_CLIENT_ID", "DISCORD_CLIENT_SECRET", "DISCORD_ADMIN_USER_IDS", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "TOKEN_ENCRYPTION_KEY"];

function keyProblem(name, raw) {
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32 || key.toString("base64") !== raw) return `${name} must be base64 for exactly 32 bytes`;
  if (new Set(key).size < 8) return `${name} looks like low-entropy key material`;
  return null;
}

export function productionEnvProblems(env) {
  const problems = [];
  for (const name of REQUIRED) {
    const value = env[name];
    if (!value) problems.push(`${name} is missing`);
    else if (PLACEHOLDER.test(value) || /replace-with|replace-this/i.test(value)) problems.push(`${name} still holds a placeholder`);
  }
  for (const name of ["DISCORD_CLIENT_SECRET", "GOOGLE_CLIENT_SECRET"]) if (env[name] && env[name].length < 32) problems.push(`${name} must contain at least 32 characters`);
  const ids = (env.DISCORD_ADMIN_USER_IDS ?? "").split(",").map((id) => id.trim()).filter(Boolean);
  if (env.DISCORD_ADMIN_USER_IDS && (ids.length === 0 || ids.some((id) => !/^\d{17,20}$/.test(id)))) problems.push("DISCORD_ADMIN_USER_IDS must be a comma-separated list of Discord user IDs");
  if (env.APP_URL) {
    try {
      const origin = new URL(env.APP_URL);
      if (origin.protocol !== "https:" || origin.pathname !== "/" || origin.search || origin.hash || origin.username) problems.push("APP_URL must be a plain HTTPS origin");
    } catch { problems.push("APP_URL is not a valid URL"); }
  }
  if (env.TOKEN_ENCRYPTION_KEY) { const issue = keyProblem("TOKEN_ENCRYPTION_KEY", env.TOKEN_ENCRYPTION_KEY); if (issue) problems.push(issue); }
  if (env.TOKEN_ENCRYPTION_KEY_PREVIOUS) {
    const issue = keyProblem("TOKEN_ENCRYPTION_KEY_PREVIOUS", env.TOKEN_ENCRYPTION_KEY_PREVIOUS);
    if (issue) problems.push(issue);
    else if (env.TOKEN_ENCRYPTION_KEY_PREVIOUS === env.TOKEN_ENCRYPTION_KEY) problems.push("TOKEN_ENCRYPTION_KEY_PREVIOUS must differ from TOKEN_ENCRYPTION_KEY");
  }
  if (env.TRUSTED_PROXY_HOPS !== undefined && env.TRUSTED_PROXY_HOPS !== "" && !/^[0-5]$/.test(env.TRUSTED_PROXY_HOPS)) problems.push("TRUSTED_PROXY_HOPS must be an integer from 0 to 5");
  return problems;
}
