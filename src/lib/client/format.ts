import type { DriveAccount, View } from "./types";

export function formatBytes(raw: string | number | null | undefined) {
  if (raw === null || raw === undefined) return "—";
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB", "PB"];
  const index = Math.min(Math.floor(Math.log(value) / Math.log(1024)), units.length - 1);
  const amount = value / 1024 ** index;
  return `${amount.toFixed(index > 1 && amount < 100 ? 1 : 0)} ${units[index]}`;
}

export function formatDate(value: string | null | undefined) {
  if (!value) return "";
  const date = new Date(value);
  const now = new Date();
  if (date.toDateString() === now.toDateString()) return date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  return date.toLocaleDateString(undefined, { day: "numeric", month: "short", ...(date.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }) });
}

export const accountName = (account: DriveAccount) => account.customName || account.displayName || account.email;

const HUES = ["#0a84ff", "#30d158", "#ff9f0a", "#bf5af2", "#ff375f", "#40c8e0"];
/** Each drive keeps one colour in the storage bar, lists and sidebar. */
export const accountColor = (accounts: { id: string }[], id: string) => HUES[Math.max(0, accounts.findIndex((account) => account.id === id)) % HUES.length];

export const VIEW_TITLES: Record<View, string> = { all_files: "All Files", recent: "Recents", starred: "Starred", shared_with_me: "Shared", trash: "Trash" };

/** "Just now", "5m ago", "15d ago", "Over a month ago", or "Never" for a missing time. */
export function timeAgo(value: string | null | undefined, now = Date.now()) {
  if (!value) return "Never";
  const seconds = Math.max(0, (now - new Date(value).getTime()) / 1000);
  if (seconds < 45) return "Just now";
  if (seconds < 3600) return `${Math.max(1, Math.round(seconds / 60))}m ago`;
  if (seconds < 86_400) return `${Math.round(seconds / 3600)}h ago`;
  const days = Math.round(seconds / 86_400);
  return days <= 30 ? `${days}d ago` : "Over a month ago";
}
