"use client";

import { useEffect, useState } from "react";
import { Activity, HardDrive, ShieldCheck, Users } from "lucide-react";

type AdminData = {
  stats: { users: number; drives: number; connectedDrives: number; activeSessions: number };
  users: { id: string; discordId: string; discordUsername: string; discordGlobalName: string | null; createdAt: string; driveCount: number; sessionCount: number }[];
  events: { id: string; action: string; resourceType: string | null; createdAt: string; actor: string }[];
};

const date = (value: string) => new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));

export default function AdminPanel() {
  const [data, setData] = useState<AdminData | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let alive = true;
    fetch("/api/admin/overview", { cache: "no-store" }).then(async (response) => {
      if (!response.ok) throw new Error(response.status === 403 ? "Your account does not have administrator access." : "The admin overview could not be loaded.");
      return response.json() as Promise<AdminData>;
    }).then((result) => { if (alive) setData(result); }).catch((reason: unknown) => { if (alive) setError(reason instanceof Error ? reason.message : "The admin overview could not be loaded."); });
    return () => { alive = false; };
  }, []);

  if (error) return <div className="content-area"><div className="page-heading-row"><div><div className="eyebrow">CLOUDDOCK ADMIN</div><h1>Admin panel</h1></div></div><div className="inline-error" role="alert">{error}</div></div>;
  return <div className="content-area admin-area">
    <div className="page-heading-row"><div><div className="eyebrow">CLOUDDOCK ADMIN</div><h1>Admin panel</h1><p className="page-subtitle">User, connection, and security activity overview.</p></div><span className="admin-access-pill"><ShieldCheck size={13} /> Admin access</span></div>
    <div className="admin-stats">
      <AdminStat icon={Users} label="CloudDock users" value={data?.stats.users} />
      <AdminStat icon={HardDrive} label="Connected drives" value={data?.stats.connectedDrives} note={data ? `${data.stats.drives} total connections` : undefined} />
      <AdminStat icon={ShieldCheck} label="Active sessions" value={data?.stats.activeSessions} />
    </div>
    <div className="admin-columns">
      <section className="panel admin-users"><div className="panel-heading"><div><h3>User directory</h3><p>{data ? `Newest ${data.users.length} accounts` : "Loading accounts…"}</p></div></div>
        {data && data.users.length === 0 ? <div className="admin-empty">No CloudDock users yet.</div> : <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>User</th><th>Discord ID</th><th>Drives</th><th>Joined</th></tr></thead><tbody>{data?.users.map((user) => <tr key={user.id}><td><strong>{user.discordGlobalName || user.discordUsername}</strong><small>@{user.discordUsername}</small></td><td className="admin-id">{user.discordId}</td><td>{user.driveCount}</td><td>{date(user.createdAt)}</td></tr>)}</tbody></table></div>}
      </section>
      <section className="panel admin-events"><div className="panel-heading"><div><h3>Security activity</h3><p>Recent authentication and account events</p></div><Activity size={16} /></div>
        {data && data.events.length === 0 ? <div className="admin-empty">No audit events recorded yet.</div> : <div className="admin-event-list">{data?.events.map((event) => <article className="admin-event" key={event.id}><span className="admin-event-icon"><Activity size={13} /></span><div><strong>{event.action.replaceAll(".", " · ")}</strong><small>{event.actor}{event.resourceType ? ` · ${event.resourceType}` : ""}</small></div><time>{date(event.createdAt)}</time></article>)}</div>}
      </section>
    </div>
    <p className="admin-note">Admin access is limited to CloudDock account and audit metadata. This panel does not expose Google Drive files or OAuth credentials.</p>
  </div>;
}

function AdminStat({ icon: Icon, label, value, note }: { icon: typeof Users; label: string; value?: number; note?: string }) {
  return <div className="stat-card"><span className="stat-icon"><Icon size={17} /></span><span className="stat-label">{label}</span><strong className="stat-value">{value === undefined ? "—" : value.toLocaleString()}</strong><span className="stat-note">{note ?? "Live database count"}</span></div>;
}
