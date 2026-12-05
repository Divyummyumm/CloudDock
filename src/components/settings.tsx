"use client";

import { useEffect, useState } from "react";
import { Eye, FileText, HardDrive, KeyRound, LogOut, MonitorSmartphone, Plus, Shield, ShieldCheck, Upload } from "lucide-react";
import { api } from "@/lib/client/api";
import { accountColor, accountName, formatDate } from "@/lib/client/format";
import { navigate } from "@/lib/client/router";
import { useTheme } from "@/lib/client/store";
import type { DriveAccount, Identity } from "@/lib/client/types";
import { startDriveAuth, switchToReadOnly } from "@/lib/client/drives";
import { connectDrive } from "./screens";
import { Confirm, Group, IconTile, Row, Screen, Segmented, Sheet } from "./ui";

export function Avatar({ identity, size = 56 }: { identity: Identity; size?: number }) {
  const [failed, setFailed] = useState(false);
  const name = identity.discordGlobalName || identity.discordUsername;
  if (identity.discordAvatar && !failed) {
    // eslint-disable-next-line @next/next/no-img-element -- Discord's CDN already serves the right size.
    return <img className="avatar" width={size} height={size} alt="" src={`https://cdn.discordapp.com/avatars/${identity.discordId}/${identity.discordAvatar}.png?size=128`} onError={() => setFailed(true)} />;
  }
  return <span className="avatar" style={{ width: size, height: size, fontSize: size * 0.42 }}>{name.slice(0, 1).toUpperCase()}</span>;
}

function DriveSheet({ account, onClose, onChanged, toast }: { account: DriveAccount; onClose: () => void; onChanged: () => Promise<void>; toast: (message: string) => void }) {
  const [name, setName] = useState(account.customName ?? "");
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState<"disconnect" | "enable" | "readonly" | false>(false);
  const run = async (request: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try { await request(); await onChanged(); toast(done); onClose(); }
    catch (error) { setBusy(false); setConfirming(false); toast((error as Error).message); }
  };
  const url = `/api/google/accounts/${encodeURIComponent(account.id)}`;
  return <Sheet title={accountName(account)} onClose={onClose}>
    <form onSubmit={(event) => { event.preventDefault(); if (name.trim()) void run(() => api(url, { method: "PATCH", body: JSON.stringify({ customName: name.trim() }) }), "Name saved"); }}>
      <Group title="Name" footer={account.email}>
        <div className="row field-row"><input aria-label="Drive name" value={name} maxLength={80} placeholder={account.displayName || account.email} onChange={(event) => setName(event.target.value)} /><button className="text-button strong" disabled={busy || !name.trim() || name.trim() === account.customName}>Save</button></div>
      </Group>
    </form>
    <Group title="Access" footer={account.accessLevel === "full" ? "This drive can upload files and change link access. Switching to view-only revokes that at Google." : "View-only: CloudDock can browse and download, but cannot change anything in this drive."}>
      <Row icon={<IconTile color={account.accessLevel === "full" ? "#ff9f0a" : "#30b457"}>{account.accessLevel === "full" ? <Upload size={18} /> : <Eye size={18} />}</IconTile>} title={account.accessLevel === "full" ? "Upload & sharing on" : "View-only"} />
      {account.accessLevel === "full"
        ? <Row tone="tint" title="Switch to view-only" onClick={() => setConfirming("readonly")} />
        : <Row tone="tint" title="Turn on upload & sharing" onClick={() => setConfirming("enable")} />}
    </Group>
    <Group>
      {account.connectionStatus !== "connected" && <Row tone="tint" title="Reconnect" detail={account.accessLevel === "full" ? "Same access as before" : "View-only"} onClick={() => startDriveAuth(account.accessLevel, account.id)} />}
      <Row tone="danger" title="Disconnect drive" onClick={() => setConfirming("disconnect")} />
    </Group>
    {confirming === "disconnect" && <Confirm message={`Disconnect ${account.email}? Your files stay in Google Drive.`} action="Disconnect" busy={busy} onClose={() => setConfirming(false)} onConfirm={() => void run(() => api(url, { method: "DELETE" }), "Drive disconnected")} />}
    {confirming === "enable" && <Confirm message={`Allow CloudDock to upload files and change link access on ${account.email}? Google will ask you to approve this. CloudDock still never deletes or moves your files.`} action="Continue to Google" busy={busy} onClose={() => setConfirming(false)} onConfirm={() => { setBusy(true); startDriveAuth("full", account.id); }} />}
    {confirming === "readonly" && <Confirm message={`Switch ${account.email} back to view-only? CloudDock’s current access is revoked at Google, then you approve view-only access.`} action="Switch to view-only" busy={busy} onClose={() => setConfirming(false)} onConfirm={() => { setBusy(true); switchToReadOnly(account.id).catch((error: Error) => { setBusy(false); setConfirming(false); toast(error.message); }); }} />}
  </Sheet>;
}

type Session = { id: string; createdAt: string; expiresAt: string; current: boolean };

export function SettingsScreen({ identity, accounts, onChanged, toast }: { identity: Identity; accounts: DriveAccount[]; onChanged: () => Promise<void>; toast: (message: string) => void }) {
  const [theme, setTheme] = useTheme();
  const [editing, setEditing] = useState<string | null>(null);
  const [sessions, setSessions] = useState<Session[] | null>(null);
  const [confirm, setConfirm] = useState<"signout" | "others" | null>(null);
  const [busy, setBusy] = useState(false);
  const account = accounts.find((item) => item.id === editing);
  const others = sessions?.filter((session) => !session.current).length ?? 0;

  useEffect(() => {
    api<{ sessions: Session[] }>("/api/auth/sessions").then((data) => setSessions(data.sessions)).catch(() => setSessions([]));
  }, []);

  const run = async (task: () => Promise<void>) => {
    setBusy(true);
    try { await task(); } catch (error) { toast((error as Error).message); }
    setBusy(false);
    setConfirm(null);
  };
  const signOut = () => run(async () => { await api("/api/auth/logout", { method: "POST" }); window.location.assign("/login"); });
  const revokeOthers = () => run(async () => {
    await api("/api/auth/sessions", { method: "DELETE", body: JSON.stringify({ preserveCurrent: true }) });
    setSessions((list) => list?.filter((session) => session.current) ?? null);
    toast("Signed out other devices");
  });
  const rotate = () => run(async () => {
    const { rotated } = await api<{ rotated: number }>("/api/google/accounts/rotate-tokens", { method: "POST" });
    toast(`Re-encrypted ${rotated} drive${rotated === 1 ? "" : "s"}`);
  });

  return <Screen title="Settings">
    <div className="settings-column">
      <Group><div className="profile"><Avatar identity={identity} /><div><strong>{identity.discordGlobalName || identity.discordUsername}</strong><span>@{identity.discordUsername} on Discord</span></div></div></Group>
      <Group title="Appearance">
        <div className="row-pad"><Segmented label="Appearance" value={theme} onChange={setTheme} options={[{ value: "dark", label: "Dark" }, { value: "light", label: "Light" }, { value: "auto", label: "Automatic" }]} /></div>
      </Group>
      <Group title="Google drives" footer="Drives are view-only until you turn on upload & sharing for that drive. CloudDock never deletes or moves your files.">
        {accounts.map((item) => <Row key={item.id} icon={<IconTile color={accountColor(accounts, item.id)}><HardDrive size={18} /></IconTile>} title={accountName(item)} detail={`${item.email} · ${item.accessLevel === "full" ? "Upload & sharing on" : "View-only"}`}
          value={item.connectionStatus === "connected" ? undefined : <span className="warning">Reconnect</span>} chevron onClick={() => setEditing(item.id)} />)}
        <Row tone="tint" icon={<IconTile color="var(--fill)"><Plus size={18} color="var(--tint)" /></IconTile>} title="Connect Google Drive" onClick={connectDrive} />
      </Group>
      <Group title="Security">
        <Row icon={<IconTile color="#30b457"><MonitorSmartphone size={18} /></IconTile>} title="Signed-in devices" value={sessions?.length || "—"} />
        {sessions?.filter((session) => session.current).map((session) => <Row key={session.id} title="This device" detail={`Signed in ${formatDate(session.createdAt)}`} />)}
        <Row tone="tint" title="Sign out other devices" disabled={!others} onClick={() => setConfirm("others")} />
      </Group>
      {identity.isAdmin && <Group title="Administration" footer="Use “Re-encrypt” only after the server’s encryption key has been changed.">
        <Row icon={<IconTile color="#5e5ce6"><Shield size={18} /></IconTile>} title="Admin dashboard" chevron onClick={() => navigate({ screen: "admin" })} />
        <Row icon={<IconTile color="#8e8e93"><KeyRound size={18} /></IconTile>} title="Re-encrypt my drive keys" disabled={busy || !accounts.length} onClick={() => void rotate()} />
      </Group>}
      <Group title="About">
        <Row icon={<IconTile color="#0a84ff"><ShieldCheck size={18} /></IconTile>} title="Privacy Policy" chevron href="/privacy" />
        <Row icon={<IconTile color="#8e8e93"><FileText size={18} /></IconTile>} title="Terms of Service" chevron href="/terms" />
      </Group>
      <Group><Row tone="danger" icon={<LogOut size={20} />} title="Sign out" onClick={() => setConfirm("signout")} /></Group>
    </div>
    {account && <DriveSheet account={account} onClose={() => setEditing(null)} onChanged={onChanged} toast={toast} />}
    {confirm === "signout" && <Confirm message="Sign out of CloudDock on this device?" action="Sign out" busy={busy} onClose={() => setConfirm(null)} onConfirm={() => void signOut()} />}
    {confirm === "others" && <Confirm message={`Sign out ${others} other device${others === 1 ? "" : "s"}?`} action="Sign out others" busy={busy} onClose={() => setConfirm(null)} onConfirm={() => void revokeOthers()} />}
  </Screen>;
}
