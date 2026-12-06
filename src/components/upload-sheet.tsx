"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, CircleAlert, FolderUp, HardDrive, Upload, X } from "lucide-react";
import { accountColor, accountName, formatBytes } from "@/lib/client/format";
import { useFeatures } from "@/lib/client/features";
import type { DriveAccount, Folder } from "@/lib/client/types";
import { startDriveAuth } from "@/lib/client/drives";
import { uploadFile } from "@/lib/client/upload";
import { ensureFolders, readDrop, readFileList, type DropResult } from "@/lib/client/upload-tree";
import { Notice } from "./files";
import { Group, IconTile, Row, Sheet, Spinner } from "./ui";

/** `dropped` is set when files or folders were dropped onto the page or onto a folder instead of into this sheet. */
export type UploadDestination = { accountId?: string; folder?: Folder; dropped?: Promise<DropResult> };
type Item = { id: number; file: File; dir: string[]; state: "uploading" | "done" | "error"; progress: number; error?: string; abort?: () => void };
type Job = { item: Item; accountId: string; folderId?: string };

const PARALLEL = 2;
const RETRY_WAIT_MS = 15_000;
const RETRIES = 4;
let nextId = 1;

const labelOf = (item: Item) => [...item.dir, item.file.name].join("/");

export default function UploadSheet({ accounts, destination, onClose, onUploaded }: { accounts: DriveAccount[]; destination: UploadDestination; onClose: () => void; onUploaded: () => void }) {
  const features = useFeatures();
  const connected = accounts.filter((account) => account.connectionStatus === "connected");
  // Only drives where upload & sharing was turned on can receive files; the server enforces this too.
  const drives = connected.filter((account) => account.accessLevel === "full");
  const locked = connected.filter((account) => account.accessLevel !== "full");
  const [accountId, setAccountId] = useState(destination.accountId && drives.some((item) => item.id === destination.accountId) ? destination.accountId : drives.length === 1 ? drives[0].id : "");
  const [items, setItems] = useState<Item[]>([]);
  const [dragging, setDragging] = useState(false);
  const [pending, setPending] = useState<DropResult | null>(null);
  const files = useRef<HTMLInputElement>(null);
  const queue = useRef<Job[]>([]);
  const running = useRef(0);
  const uploaded = useRef(0);
  const alive = useRef(true);
  const closed = useRef(false);
  const started = useRef<DropResult | null>(null);
  const folderCache = useRef(new Map<string, Promise<string>>());

  // The folder only applies when it belongs to the drive that was picked; otherwise the file goes to the top of that drive.
  const folder = destination.folder && destination.accountId === accountId ? destination.folder : undefined;
  const folderId = folder?.id;
  const account = drives.find((item) => item.id === accountId);
  const busy = items.some((item) => item.state === "uploading");

  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const patch = useCallback((id: number, change: Partial<Item>) => { if (alive.current) setItems((list) => list.map((item) => item.id === id ? { ...item, ...change } : item)); }, []);

  const wait = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

  // One file: create its folders if it came from a folder, then upload. A "too many uploads" answer is waited out and retried.
  const run = useCallback(async (job: Job) => {
    const { item } = job;
    const target = item.dir.length ? await ensureFolders(folderCache.current, job.accountId, job.folderId, item.dir) : job.folderId;
    for (let attempt = 1; ; attempt += 1) {
      if (closed.current) throw new Error("Cancelled");
      const { promise, abort } = uploadFile(item.file, { accountId: job.accountId, folderId: target }, (progress) => patch(item.id, { progress }));
      patch(item.id, { abort });
      try { await promise; return; }
      catch (error) {
        if ((error as { status?: number }).status !== 429 || attempt >= RETRIES) throw error;
        patch(item.id, { progress: 0 });
        await wait(RETRY_WAIT_MS);
      }
    }
  }, [patch]);

  // The queue runner lives in a ref so it can call itself when a job ends without referring to a stale closure.
  const runner = useRef<() => void>(() => undefined);
  useEffect(() => {
    runner.current = function pump() {
      while (running.current < PARALLEL && queue.current.length) {
        const job = queue.current.shift()!;
        running.current += 1;
        run(job)
          .then(() => { uploaded.current += 1; patch(job.item.id, { state: "done", progress: 1, abort: undefined }); })
          .catch((error: Error) => patch(job.item.id, { state: "error", error: error.message, abort: undefined }))
          .finally(() => {
            running.current -= 1;
            runner.current();
            if (!running.current && !queue.current.length && uploaded.current) { onUploaded(); uploaded.current = 0; }
          });
      }
    };
  }, [onUploaded, patch, run]);

  const add = useCallback(async (result: DropResult) => {
    if (!accountId || !features.upload) return;
    // Empty folders have no file to carry them along, so they are created up front.
    if (result.emptyFolders.length) {
      const made = await Promise.allSettled(result.emptyFolders.map((path) => ensureFolders(folderCache.current, accountId, folderId, path)));
      if (made.some((entry) => entry.status === "fulfilled")) { if (result.items.length) uploaded.current += 1; else onUploaded(); }
    }
    const added: Item[] = result.items.map(({ file, dir }) => ({ id: nextId++, file, dir, state: "uploading", progress: 0 }));
    if (!added.length) return;
    if (alive.current) setItems((list) => [...added, ...list]);
    queue.current.push(...added.map((item) => ({ item, accountId, folderId })));
    runner.current();
  }, [accountId, folderId, features.upload, onUploaded]);

  // Files dropped onto the page arrive as a promise (the folder tree is still being read).
  useEffect(() => {
    let live = true;
    void destination.dropped?.then((result) => { if (live) setPending(result); });
    return () => { live = false; };
  }, [destination.dropped]);

  // They start as soon as a drive is known; with several drives that is after the person picks one.
  useEffect(() => {
    if (pending && accountId && started.current !== pending) { started.current = pending; void add(pending); }
  }, [pending, accountId, add]);

  const close = () => { closed.current = true; queue.current = []; items.forEach((item) => item.abort?.()); onClose(); };
  const destinationText = account ? `${accountName(account)} › ${folder?.name ?? "Top level"}` : "Choose a drive first";
  const disabled = !accountId || !features.upload;

  return <Sheet title="Upload" onClose={close}>
    {!features.upload && <Notice>An administrator turned off uploads for your account.</Notice>}
    {connected.length === 0 && <Notice>Connect a Google Drive first.</Notice>}
    {connected.length > 0 && drives.length === 0 && <Notice>Your drives are view-only. Turn on upload & sharing for the drive you want to upload to.</Notice>}
    {pending && !accountId && drives.length > 1 && <Notice>{`${pending.items.length} ${pending.items.length === 1 ? "file is" : "files are"} ready. Pick a drive to start uploading.`}</Notice>}
    {drives.length > 1 && <Group title="Upload to" footer="Pick any of your connected drives.">
      {drives.map((item) => <Row key={item.id} icon={<IconTile color={accountColor(accounts, item.id)}><HardDrive size={18} /></IconTile>} title={accountName(item)} detail={item.email}
        value={item.id === accountId ? <Check size={20} aria-label="Selected" color="var(--tint)" /> : ""} disabled={busy} onClick={() => setAccountId(item.id)} />)}
    </Group>}
    {locked.length > 0 && <Group title="View-only drives" footer="Turning this on sends you to Google to approve it for that one drive.">
      {locked.map((item) => <Row key={item.id} icon={<IconTile color="var(--fill)"><HardDrive size={18} /></IconTile>} title={accountName(item)} detail={item.email}
        value={<span className="text-tint">Turn on</span>} disabled={busy} onClick={() => startDriveAuth("full", item.id)} />)}
    </Group>}
    <div className={`dropzone${dragging ? " is-over" : ""}${disabled ? " is-disabled" : ""}`}
      onDragOver={(event) => { event.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)}
      onDrop={(event) => { event.preventDefault(); setDragging(false); if (!disabled) void readDrop(event.dataTransfer).then(add); }}>
      <Upload size={30} aria-hidden="true" />
      <p><strong>Drop files or folders here</strong><span>{destinationText}</span></p>
      <div className="button-row dropzone-buttons">
        <button className="button button-filled" disabled={disabled} onClick={() => files.current?.click()}>Choose files</button>
        <button className="button button-tinted" disabled={disabled} onClick={() => document.getElementById("cd-folder-input")?.click()}><FolderUp size={18} />Choose folder</button>
      </div>
      <input ref={files} type="file" multiple hidden onChange={(event) => { if (event.target.files) void add(readFileList(event.target.files)); event.target.value = ""; }} />
      <input id="cd-folder-input" type="file" hidden multiple ref={(node) => node?.setAttribute("webkitdirectory", "")} onChange={(event) => { if (event.target.files) void add(readFileList(event.target.files)); event.target.value = ""; }} />
    </div>
    {items.length > 0 && <Group title="Uploads">
      {items.map((item) => <div className="row upload-row" key={item.id}>
        <span className="row-main">
          <span className="row-text">
            <span className="row-title">{labelOf(item)}</span>
            <span className="row-detail">{item.state === "error" ? <span className="warning">{item.error}</span> : item.state === "done" ? `Uploaded, ${formatBytes(item.file.size)}` : `${Math.round(item.progress * 100)}% of ${formatBytes(item.file.size)}`}</span>
            {item.state === "uploading" && <progress max={1} value={item.progress} aria-label={`Uploading ${labelOf(item)}`} />}
          </span>
          {item.state === "uploading" ? <><Spinner /><button className="text-button" aria-label={`Cancel ${item.file.name}`} onClick={() => item.abort?.()}><X size={16} /></button></>
            : item.state === "done" ? <Check size={20} color="var(--tint)" aria-label="Done" /> : <CircleAlert size={20} className="warning" aria-label="Failed" />}
        </span>
      </div>)}
    </Group>}
  </Sheet>;
}
