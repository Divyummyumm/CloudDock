"use client";

import { useState } from "react";
import { Check, HardDrive } from "lucide-react";
import { accountColor, accountName } from "@/lib/client/format";
import { startDriveAuth } from "@/lib/client/drives";
import { showToast } from "@/lib/client/toast";
import type { DriveAccount, Folder } from "@/lib/client/types";
import { createFolder } from "@/lib/client/upload-tree";
import { Notice } from "./files";
import { Group, IconTile, Row, Sheet } from "./ui";

/** Makes an empty folder, at the top of a drive or inside the folder that is open. */
export default function NewFolderSheet({ accounts, accountId, parent, onClose, onCreated }: { accounts: DriveAccount[]; accountId?: string; parent?: Folder; onClose: () => void; onCreated: () => void }) {
  // Only drives where upload & sharing was turned on can be changed; the server enforces this too.
  const drives = accounts.filter((account) => account.connectionStatus === "connected" && account.accessLevel === "full");
  const [drive, setDrive] = useState(accountId && drives.some((item) => item.id === accountId) ? accountId : drives.length === 1 && !accountId ? drives[0].id : "");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const viewOnly = Boolean(accountId) && !drives.some((item) => item.id === accountId);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!drive || !name.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      const created = await createFolder(drive, name.trim(), parent?.id);
      showToast(`Created “${created.name}”`);
      onCreated();
      onClose();
    } catch (reason) { setError((reason as Error).message); setBusy(false); }
  };

  const where = drive ? `${accountName(drives.find((item) => item.id === drive)!)} › ${parent?.name ?? "Top level"}` : "Choose a drive first";
  return <Sheet title="New folder" onClose={onClose}>
    {error && <Notice>{error}</Notice>}
    {viewOnly && <Notice action="Turn on" onAction={() => startDriveAuth("full", accountId!)}>This drive is view-only. Turn on upload & sharing to create folders in it.</Notice>}
    {!viewOnly && drives.length === 0 && <Notice>Turn on upload & sharing for a drive in Settings to create folders.</Notice>}
    {!accountId && drives.length > 1 && <Group title="Create in">
      {drives.map((item) => <Row key={item.id} icon={<IconTile color={accountColor(accounts, item.id)}><HardDrive size={18} /></IconTile>} title={accountName(item)} detail={item.email}
        value={item.id === drive ? <Check size={20} aria-label="Selected" color="var(--tint)" /> : ""} onClick={() => setDrive(item.id)} />)}
    </Group>}
    <form onSubmit={(event) => void submit(event)}>
      <Group title="Name" footer={where}>
        <div className="row field-row"><input autoFocus aria-label="Folder name" value={name} maxLength={255} placeholder="Untitled folder" onChange={(event) => setName(event.target.value)} /><button className="text-button strong" disabled={busy || !drive || !name.trim()}>{busy ? "Creating…" : "Create"}</button></div>
      </Group>
    </form>
  </Sheet>;
}
