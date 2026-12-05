"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, CircleAlert, HardDrive, Upload, X } from "lucide-react";
import { accountColor, accountName, formatBytes } from "@/lib/client/format";
import { useFeatures } from "@/lib/client/features";
import type { DriveAccount, Folder } from "@/lib/client/types";
import { startDriveAuth } from "@/lib/client/drives";
import { uploadFile } from "@/lib/client/upload";
import { Notice } from "./files";
import { Group, IconTile, Row, Sheet, Spinner } from "./ui";

export type UploadDestination = { accountId?: string; folder?: Folder };
type Item = { id: number; file: File; state: "uploading" | "done" | "error"; progress: number; error?: string; abort?: () => void };

const PARALLEL = 2;
let nextId = 1;

export default function UploadSheet({ accounts, destination, onClose, onUploaded }: { accounts: DriveAccount[]; destination: UploadDestination; onClose: () => void; onUploaded: () => void }) {
  const features = useFeatures();
  const connected = accounts.filter((account) => account.connectionStatus === "connected");
  // Only drives where upload & sharing was turned on can receive files; the server enforces this too.
  const drives = connected.filter((account) => account.accessLevel === "full");
  const locked = connected.filter((account) => account.accessLevel !== "full");
  const [accountId, setAccountId] = useState(destination.accountId && drives.some((item) => item.id === destination.accountId) ? destination.accountId : drives.length === 1 ? drives[0].id : "");
  const [items, setItems] = useState<Item[]>([]);
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const queue = useRef<{ item: Item; accountId: string; folderId?: string }[]>([]);
  const running = useRef(0);
  const uploaded = useRef(0);
  const alive = useRef(true);

  // The folder only applies when it belongs to the drive that was picked; otherwise the file goes to the top of that drive.
  const folder = destination.folder && destination.accountId === accountId ? destination.folder : undefined;
  const account = drives.find((item) => item.id === accountId);
  const busy = items.some((item) => item.state === "uploading");

  useEffect(() => () => { alive.current = false; }, []);

  const patch = useCallback((id: number, change: Partial<Item>) => { if (alive.current) setItems((list) => list.map((item) => item.id === id ? { ...item, ...change } : item)); }, []);

  // The queue runner lives in a ref so it can call itself when a job ends without referring to a stale closure.
  const runner = useRef<() => void>(() => undefined);
  useEffect(() => {
    runner.current = function pump() {
      while (running.current < PARALLEL && queue.current.length) {
        const job = queue.current.shift()!;
        running.current += 1;
        const { promise, abort } = uploadFile(job.item.file, { accountId: job.accountId, folderId: job.folderId }, (progress) => patch(job.item.id, { progress }));
        patch(job.item.id, { abort });
        promise
          .then(() => { uploaded.current += 1; patch(job.item.id, { state: "done", progress: 1, abort: undefined }); })
          .catch((error: Error) => patch(job.item.id, { state: "error", error: error.message, abort: undefined }))
          .finally(() => {
            running.current -= 1;
            runner.current();
            if (!running.current && !queue.current.length && uploaded.current) { onUploaded(); uploaded.current = 0; }
          });
      }
    };
  }, [onUploaded, patch]);

  const add = (files: FileList | File[]) => {
    if (!accountId || !features.upload) return;
    const added = [...files].map((file) => ({ id: nextId++, file, state: "uploading" as const, progress: 0 }));
    if (!added.length) return;
    setItems((list) => [...added, ...list]);
    queue.current.push(...added.map((item) => ({ item, accountId, folderId: folder?.id })));
    runner.current();
  };

  const close = () => { queue.current = []; items.forEach((item) => item.abort?.()); onClose(); };
  const destinationText = account ? `${accountName(account)} › ${folder?.name ?? "Top level"}` : "Choose a drive first";

  return <Sheet title="Upload" onClose={close}>
    {!features.upload && <Notice>An administrator turned off uploads for your account.</Notice>}
    {connected.length === 0 && <Notice>Connect a Google Drive first.</Notice>}
    {connected.length > 0 && drives.length === 0 && <Notice>Your drives are view-only. Turn on upload & sharing for the drive you want to upload to.</Notice>}
    {drives.length > 1 && <Group title="Upload to" footer="Pick any of your connected drives.">
      {drives.map((item) => <Row key={item.id} icon={<IconTile color={accountColor(accounts, item.id)}><HardDrive size={18} /></IconTile>} title={accountName(item)} detail={item.email}
        value={item.id === accountId ? <Check size={20} aria-label="Selected" color="var(--tint)" /> : ""} disabled={busy} onClick={() => setAccountId(item.id)} />)}
    </Group>}
    {locked.length > 0 && <Group title="View-only drives" footer="Turning this on sends you to Google to approve it for that one drive.">
      {locked.map((item) => <Row key={item.id} icon={<IconTile color="var(--fill)"><HardDrive size={18} /></IconTile>} title={accountName(item)} detail={item.email}
        value={<span className="text-tint">Turn on</span>} disabled={busy} onClick={() => startDriveAuth("full", item.id)} />)}
    </Group>}
    <div className={`dropzone${dragging ? " is-over" : ""}${!accountId || !features.upload ? " is-disabled" : ""}`}
      onDragOver={(event) => { event.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)}
      onDrop={(event) => { event.preventDefault(); setDragging(false); add(event.dataTransfer.files); }}>
      <Upload size={30} aria-hidden="true" />
      <p><strong>Drop files here</strong><span>{destinationText}</span></p>
      <button className="button button-filled" disabled={!accountId || !features.upload} onClick={() => input.current?.click()}>Choose files</button>
      <input ref={input} type="file" multiple hidden onChange={(event) => { if (event.target.files) add(event.target.files); event.target.value = ""; }} />
    </div>
    {items.length > 0 && <Group title="Uploads">
      {items.map((item) => <div className="row upload-row" key={item.id}>
        <span className="row-main">
          <span className="row-text">
            <span className="row-title">{item.file.name}</span>
            <span className="row-detail">{item.state === "error" ? <span className="warning">{item.error}</span> : item.state === "done" ? `Uploaded, ${formatBytes(item.file.size)}` : `${Math.round(item.progress * 100)}% of ${formatBytes(item.file.size)}`}</span>
            {item.state === "uploading" && <progress max={1} value={item.progress} aria-label={`Uploading ${item.file.name}`} />}
          </span>
          {item.state === "uploading" ? <><Spinner /><button className="text-button" aria-label={`Cancel ${item.file.name}`} onClick={() => item.abort?.()}><X size={16} /></button></>
            : item.state === "done" ? <Check size={20} color="var(--tint)" aria-label="Done" /> : <CircleAlert size={20} className="warning" aria-label="Failed" />}
        </span>
      </div>)}
    </Group>}
  </Sheet>;
}
