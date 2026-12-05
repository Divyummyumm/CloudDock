import { api } from "./api";

/** Sends the browser to Google. `full` + an account id is the explicit "turn on upload & sharing" step. */
export function startDriveAuth(level: "read" | "full", accountId?: string) {
  const query = new URLSearchParams({ level });
  if (accountId) query.set("account", accountId);
  window.location.assign(`/api/auth/google?${query}`);
}

/** Revokes the drive's current Google access, then asks Google for a fresh read-only grant. */
export async function switchToReadOnly(accountId: string) {
  await api(`/api/google/accounts/${encodeURIComponent(accountId)}/access`, { method: "POST", body: JSON.stringify({ level: "read" }) });
  startDriveAuth("read", accountId);
}
