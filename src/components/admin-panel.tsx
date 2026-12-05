"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/client/api";
import { formatDate, timeAgo } from "@/lib/client/format";
import { showToast } from "@/lib/client/toast";
import type { Features } from "@/lib/client/types";
import { Notice } from "./files";
import { Avatar } from "./settings";
import { Confirm, Group, Row, Sheet, SkeletonRows, Toggle } from "./ui";

type AdminUser = {
  id: string; discordId: string; username: string; globalName: string | null; avatar: string | null;
  status: "active" | "blocked" | "pending"; online: boolean; lastSeenAt: string | null; lastLoginAt: string | null; createdAt: string;
  drives: number; features: Features; superUser: boolean; you: boolean;
};
type AdminData = {
  stats: { total: number; online: number; pending: number; blocked: number; drives: number; connectedDrives: number; activeSessions: number };
  signupsOpen: boolean;
  users: AdminUser[];
  events: { id: string; action: string; createdAt: string; actor: string }[];
};

const EVENTS: Record<string, string> = {
  "discord.login": "Signed in", "discord.login_failed": "Sign-in failed", "discord.login_blocked": "Blocked sign-in attempt", "discord.signup_closed": "Sign-up refused (closed)",
  "session.logout": "Signed out", "session.revoke_all": "Signed out devices",
  "google.account_connected": "Connected a drive", "google.account_disconnected": "Disconnected a drive", "google.account_renamed": "Renamed a drive",
  "google.oauth_failed": "Drive connection failed", "google.oauth_start_failed": "Drive connection failed", "google.token_keys_rotated": "Re-encrypted drive keys",
  "file.uploaded": "Uploaded a file", "file.link_access_changed": "Changed link access",
  "admin.access_removed": "Removed someone’s access", "admin.access_restored": "Restored someone’s access", "admin.features_changed": "Changed someone’s features",
  "admin.user_deleted": "Deleted a person", "admin.signups_opened": "Turned sign-ups on", "admin.signups_closed": "Turned sign-ups off",
};

const FEATURE_LABELS: { key: keyof Features; title: string; detail: string }[] = [
  { key: "upload", title: "Upload files", detail: "Send files from CloudDock to their drives." },
  { key: "share", title: "Share & link access", detail: "Copy links and change who can open them." },
  { key: "download", title: "Download files", detail: "Save files to their device." },
];

const nameOf = (user: AdminUser) => user.globalName || user.username;

function StatusPill({ user }: { user: AdminUser }) {
  const [tone, label] = user.status === "blocked" ? ["blocked", "Access removed"] : user.status === "pending" ? ["pending", "Pending"] : user.online ? ["online", "Online"] : ["offline", "Offline"];
  return <span className={`pill pill-${tone}`}>{label}</span>;
}

function FeaturesSheet({ user, onClose, onSaved }: { user: AdminUser; onClose: () => void; onSaved: () => Promise<void> }) {
  const [flags, setFlags] = useState<Features>(user.features);
  const [busy, setBusy] = useState<string | null>(null);
  const toggle = async (key: keyof Features, value: boolean) => {
    const previous = flags;
    setFlags({ ...flags, [key]: value });
    setBusy(key);
    try { await api(`/api/admin/users/${user.id}`, { method: "PATCH", body: JSON.stringify({ features: { [key]: value } }) }); await onSaved(); }
    catch (error) { setFlags(previous); showToast((error as Error).message); }
    setBusy(null);
  };
  return <Sheet title={`Features for ${nameOf(user)}`} onClose={onClose}>
    <Group footer="Changes apply right away, even if they’re signed in.">
      {FEATURE_LABELS.map(({ key, title, detail }) => <div className="row" key={key}>
        <span className="row-main"><span className="row-text"><span className="row-title">{title}</span><span className="row-detail">{detail}</span></span>
          <Toggle label={title} checked={flags[key]} disabled={busy === key} onChange={(value) => void toggle(key, value)} /></span>
      </div>)}
    </Group>
  </Sheet>;
}

export default function AdminPanel() {
  const [data, setData] = useState<AdminData | null>(null);
  const [error, setError] = useState("");
  const [features, setFeatures] = useState<AdminUser | null>(null);
  const [confirm, setConfirm] = useState<{ kind: "remove" | "delete"; user: AdminUser } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try { setData(await api<AdminData>("/api/admin/overview")); setError(""); }
    catch (reason) { setError((reason as Error).message); }
  }, []);

  useEffect(() => {
    const refresh = () => api<AdminData>("/api/admin/overview").then((next) => { setData(next); setError(""); }).catch((reason: Error) => setError(reason.message));
    void refresh();
    // "Online now" is only useful if it stays fresh.
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void refresh(); }, 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const act = async (request: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try { await request(); await load(); showToast(done); }
    catch (reason) { showToast((reason as Error).message); }
    setBusy(false);
    setConfirm(null);
  };
  const patchUser = (user: AdminUser, body: object) => api(`/api/admin/users/${user.id}`, { method: "PATCH", body: JSON.stringify(body) });

  if (error && !data) return <Notice action="Try again" onAction={() => void load()}>{error}</Notice>;
  if (!data) return <SkeletonRows />;
  const { stats } = data;

  return <div className="admin">
    <dl className="admin-stats">
      <div><dt>Total users</dt><dd>{stats.total.toLocaleString()}</dd></div>
      <div><dt>Online now</dt><dd>{stats.online.toLocaleString()}</dd></div>
      <div><dt>Pending</dt><dd>{stats.pending.toLocaleString()}</dd></div>
      <div><dt>Blocked</dt><dd>{stats.blocked.toLocaleString()}</dd></div>
    </dl>

    <section className="admin-card" aria-labelledby="people-title">
      <h2 id="people-title">People using CloudDock</h2>
      <div className="admin-toggle">
        <Toggle label="Allow new people to sign up with Discord" checked={data.signupsOpen} disabled={busy}
          onChange={(value) => void act(() => api("/api/admin/settings", { method: "PUT", body: JSON.stringify({ signupsOpen: value }) }), value ? "Sign-ups are on" : "Sign-ups are off")} />
        <div><strong>Allow new people to sign up with Discord</strong><span>Turn off to stop new accounts. Existing people keep access, and super users can always sign in.</span></div>
      </div>

      <div className="admin-table" role="table" aria-label="People">
        <div className="admin-head" role="row">
          <span role="columnheader">User</span><span role="columnheader">Status</span><span role="columnheader">Last seen</span><span role="columnheader">Last login</span><span role="columnheader">Drives</span><span role="columnheader" className="sr-only">Actions</span>
        </div>
        {data.users.map((user) => <div className="admin-row" role="row" key={user.id}>
          <span className="admin-user" role="cell">
            <Avatar identity={{ id: user.id, discordId: user.discordId, discordUsername: user.username, discordGlobalName: user.globalName, discordAvatar: user.avatar, isAdmin: false, features: user.features }} size={40} />
            <span><strong>{nameOf(user)}{user.superUser && <em className="badge">Super user</em>}{user.you && <small>(you)</small>}</strong><small>Discord ID {user.discordId}</small></span>
          </span>
          <span role="cell" data-label="Status"><StatusPill user={user} /></span>
          <span role="cell" data-label="Last seen">{user.online ? "Just now" : timeAgo(user.lastSeenAt)}</span>
          <span role="cell" data-label="Last login">{timeAgo(user.lastLoginAt)}</span>
          <span role="cell" data-label="Drives">{user.drives}</span>
          <span className="admin-actions" role="cell">
            {!user.superUser && <>
              <button className="chip-button" onClick={() => setFeatures(user)}>Features</button>
              {user.status === "active"
                ? <button className="chip-button" onClick={() => setConfirm({ kind: "remove", user })}>Remove access</button>
                : <button className="chip-button" disabled={busy} onClick={() => void act(() => patchUser(user, { status: "active" }), user.status === "pending" ? "Access approved" : "Access restored")}>{user.status === "pending" ? "Approve" : "Restore access"}</button>}
              <button className="chip-button" onClick={() => setConfirm({ kind: "delete", user })}>Delete</button>
            </>}
          </span>
        </div>)}
      </div>
      <p className="admin-note">Remove access signs the person out right away and blocks them from logging in again. Their data is kept, and Restore access brings it back. Delete erases the account, its saved drive connections and settings for good. Files stay in Google Drive.</p>
    </section>

    <Group title="Recent activity" footer={`${stats.connectedDrives} of ${stats.drives} connected drives are healthy, with ${stats.activeSessions} active sessions. Shows account details only, never files or credentials.`}>
      {data.events.length === 0 && <Row title="No activity yet" />}
      {data.events.map((event) => <Row key={event.id} title={EVENTS[event.action] ?? event.action} detail={event.actor} value={formatDate(event.createdAt)} />)}
    </Group>

    {features && <FeaturesSheet user={features} onClose={() => setFeatures(null)} onSaved={load} />}
    {confirm?.kind === "remove" && <Confirm message={`Remove ${nameOf(confirm.user)}’s access? They’ll be signed out now and can’t sign in again until you restore it.`} action="Remove access" busy={busy} onClose={() => setConfirm(null)}
      onConfirm={() => void act(() => patchUser(confirm.user, { status: "blocked" }), "Access removed")} />}
    {confirm?.kind === "delete" && <Confirm message={`Delete ${nameOf(confirm.user)} and everything CloudDock stores for them? This can’t be undone.`} action="Delete" busy={busy} onClose={() => setConfirm(null)}
      onConfirm={() => void act(() => api(`/api/admin/users/${confirm.user.id}`, { method: "DELETE" }), "Person deleted")} />}
  </div>;
}
