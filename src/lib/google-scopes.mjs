// Two access levels per drive. Read-only is the default; full is granted per drive, on request.
export const READ_SCOPE = "https://www.googleapis.com/auth/drive.readonly";
export const FULL_SCOPE = "https://www.googleapis.com/auth/drive";
const BASE = "openid email profile";

export function scopesFor(level) {
  return `${BASE} ${level === "full" ? FULL_SCOPE : READ_SCOPE}`;
}

/** What Google actually granted (people can untick boxes on the consent screen). null = no Drive access at all. */
export function levelFromGranted(scope) {
  const granted = String(scope ?? "").split(" ");
  if (granted.includes(FULL_SCOPE)) return "full";
  if (granted.includes(READ_SCOPE)) return "read";
  return null;
}
