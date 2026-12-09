"use client";

import { useEffect, useState } from "react";
import { Check, Download, Eye, ExternalLink, FolderInput, Pencil, RotateCcw, Star, Trash2, File, FileArchive, FileSpreadsheet, FileText, Film, Folder as FolderIcon, Ellipsis, FolderOpen, Globe, Image as ImageIcon, Info, Link2, Lock, Music, Presentation, Share, TriangleAlert } from "lucide-react";
import { FOLDER_MIME } from "@/lib/drive-query.mjs";
import { api } from "@/lib/client/api";
import { useFeatures } from "@/lib/client/features";
import { accountColor, formatBytes, formatDate } from "@/lib/client/format";
import { navigate } from "@/lib/client/router";
import { startDriveAuth } from "@/lib/client/drives";
import { readDrop, type DropResult } from "@/lib/client/upload-tree";
import { copyText, showToast } from "@/lib/client/toast";
import type { DriveAccount, DriveFile, Folder, LinkAccess, View } from "@/lib/client/types";
import type { useFiles } from "@/lib/client/use-files";
import { PopoverMenu, type MenuAnchor, type MenuItem } from "./menu";
import MoveSheet from "./move-sheet";
import { Empty, Group, IconTile, Row, Sheet, SkeletonRows, Spinner } from "./ui";

const SHORTCUT_MIME = "application/vnd.google-apps.shortcut";
const EXPORTABLE = ["document", "spreadsheet", "presentation", "drawing"].map((kind) => `application/vnd.google-apps.${kind}`);

const effectiveType = (file: DriveFile) => (file.mimeType === SHORTCUT_MIME ? file.shortcutDetails?.targetMimeType : null) ?? file.mimeType ?? "";
export const isFolder = (file: DriveFile) => effectiveType(file) === FOLDER_MIME;
const canDownload = (file: DriveFile) => EXPORTABLE.includes(file.mimeType) || !file.mimeType?.startsWith("application/vnd.google-apps.");

function kindOf(file: DriveFile) {
  const type = effectiveType(file);
  if (type === FOLDER_MIME) return { Icon: FolderIcon, color: "#32a9f5", label: "Folder" };
  if (type === "application/pdf") return { Icon: FileText, color: "#ff453a", label: "PDF" };
  if (type.includes("spreadsheet") || type.includes("excel") || type === "text/csv") return { Icon: FileSpreadsheet, color: "#30b457", label: "Spreadsheet" };
  if (type.includes("presentation") || type.includes("powerpoint")) return { Icon: Presentation, color: "#ff9f0a", label: "Presentation" };
  if (type.startsWith("image/")) return { Icon: ImageIcon, color: "#af52de", label: "Image" };
  if (type.startsWith("video/")) return { Icon: Film, color: "#ff375f", label: "Video" };
  if (type.startsWith("audio/")) return { Icon: Music, color: "#ff2d92", label: "Audio" };
  if (/zip|compressed|tar|rar/.test(type)) return { Icon: FileArchive, color: "#8e8e93", label: "Archive" };
  if (type.includes("document") || type.includes("word") || type.startsWith("text/")) return { Icon: FileText, color: "#0a84ff", label: "Document" };
  return { Icon: File, color: "#8e8e93", label: "File" };
}

function FileGlyph({ file, size = 36 }: { file: DriveFile; size?: number }) {
  const { Icon, color } = kindOf(file);
  const folder = isFolder(file);
  return <span className={`file-glyph${folder ? " is-folder" : ""}`} style={{ width: size, height: size, color }}>
    <Icon size={folder ? size * 0.95 : size * 0.55} fill={folder ? "currentColor" : "none"} strokeWidth={folder ? 1 : 2} />
  </span>;
}

export function openFile(file: DriveFile, context: { view: View; path: Folder[] }, select: (file: DriveFile) => void) {
  const id = (file.mimeType === SHORTCUT_MIME ? file.shortcutDetails?.targetId : null) ?? file.id;
  if (isFolder(file)) navigate({ screen: "files", view: context.view, accountId: file.account.id, path: [...context.path, { id, name: file.name }] });
  else select(file);
}

type ListProps = { files: DriveFile[]; accounts: DriveAccount[]; layout?: "list" | "grid"; dateField?: "modifiedTime" | "viewedByMeTime"; onOpen: (file: DriveFile) => void; onChanged?: () => void; onUploadTo?: (folder: DriveFile, dropped: Promise<DropResult>) => void };
const PREVIEWABLE = ["image/png", "image/jpeg", "image/gif", "image/webp", "application/pdf", "text/plain", ...EXPORTABLE];

export const realId = (file: DriveFile) => (file.mimeType === SHORTCUT_MIME ? file.shortcutDetails?.targetId : null) ?? file.id;
/** A real folder, not a shortcut that points to one. */
const isRealFolder = (file: DriveFile) => file.mimeType === FOLDER_MIME;
const downloadUrl = (file: DriveFile) => `/api/drive/files/${encodeURIComponent(file.id)}/download?accountId=${encodeURIComponent(file.account.id)}`;

export function startDownload(file: DriveFile) {
  const link = document.createElement("a");
  link.href = downloadUrl(file);
  link.download = "";
  document.body.appendChild(link);
  link.click();
  link.remove();
}

export async function copyFileLink(file: DriveFile) {
  if (!file.webViewLink) { showToast("This item has no link."); return; }
  showToast((await copyText(file.webViewLink)) ? "Link copied" : "Couldn’t copy the link");
}

async function changeFile(file: DriveFile, body: Record<string, unknown>, done: string, onChanged?: () => void) {
  try {
    // The item itself, not what a shortcut points to: trashing a shortcut must never trash the original.
    await api(`/api/drive/files/${encodeURIComponent(file.id)}`, { method: "PATCH", body: JSON.stringify({ accountId: file.account.id, ...body }) });
    showToast(done);
    onChanged?.();
  } catch (reason) { showToast((reason as Error).message); }
}

async function deleteForever(file: DriveFile, onChanged?: () => void) {
  if (!window.confirm(isRealFolder(file) ? `Permanently delete the folder “${file.name}” and everything in it? This can’t be undone.` : `Permanently delete “${file.name}”? This can’t be undone.`)) return;
  try {
    await api(`/api/drive/files/${encodeURIComponent(file.id)}?accountId=${encodeURIComponent(file.account.id)}&confirm=permanent`, { method: "DELETE" });
    showToast("Deleted permanently");
    onChanged?.();
  } catch (reason) { showToast((reason as Error).message); }
}

function useFileMenu(onInfo: (file: DriveFile) => void, onShare: (file: DriveFile) => void, onMove: (file: DriveFile) => void, onChanged?: () => void) {
  const features = useFeatures();
  return (file: DriveFile): MenuItem[] => {
    const folder = isFolder(file);
    const items: MenuItem[] = folder
      ? [{ label: "Open", icon: <FolderOpen size={16} />, onSelect: () => onInfo(file) }]
      : [{ label: "Get info", icon: <Info size={16} />, onSelect: () => onInfo(file) }];
    if (file.webViewLink) items.push({ label: "Open in Drive", icon: <ExternalLink size={16} />, onSelect: () => { window.open(file.webViewLink!, "_blank", "noopener,noreferrer"); } });
    items.push({ label: "Copy link", icon: <Link2 size={16} />, divider: true, onSelect: () => void copyFileLink(file) });
    items.push({ label: "Share & link access…", icon: <Share size={16} />, disabled: !features.share || file.capabilities?.canShare === false, onSelect: () => onShare(file) });
    if (!folder && canDownload(file)) items.push({ label: EXPORTABLE.includes(file.mimeType) ? "Download as PDF" : "Download", icon: <Download size={16} />, divider: true, disabled: !features.download, onSelect: () => startDownload(file) });
    if (!folder && features.download && PREVIEWABLE.includes(file.mimeType)) items.push({ label: "Preview", icon: <Eye size={16} />, onSelect: () => { window.open(`/api/drive/files/${encodeURIComponent(file.id)}/preview?accountId=${encodeURIComponent(file.account.id)}`, "_blank", "noopener,noreferrer"); } });
    // Changing files needs upload & sharing turned on for that drive; the server enforces this too.
    if (file.account.accessLevel === "full") {
      if (file.trashed) {
        items.push({ label: "Restore", icon: <RotateCcw size={16} />, divider: true, onSelect: () => void changeFile(file, { action: "restore" }, "Restored", onChanged) });
        items.push({ label: "Delete permanently…", icon: <Trash2 size={16} />, danger: true, onSelect: () => void deleteForever(file, onChanged) });
      } else {
        items.push({ label: file.starred ? "Remove star" : "Add star", icon: <Star size={16} />, divider: true, onSelect: () => void changeFile(file, { action: file.starred ? "unstar" : "star" }, file.starred ? "Star removed" : "Starred", onChanged) });
        items.push({ label: "Move to…", icon: <FolderInput size={16} />, onSelect: () => onMove(file) });
        items.push({ label: "Rename…", icon: <Pencil size={16} />, onSelect: () => { const name = window.prompt("New name", file.name)?.trim(); if (name && name !== file.name) void changeFile(file, { action: "rename", name }, "Renamed", onChanged); } });
        const real = isRealFolder(file);
        items.push({ label: real ? "Delete folder…" : "Move to trash", icon: <Trash2 size={16} />, danger: true, onSelect: () => {
          if (real && !window.confirm(`Delete the folder “${file.name}” and everything in it? It goes to the trash, and you can restore it from there.`)) return;
          void changeFile(file, { action: "trash" }, real ? "Folder moved to trash" : "Moved to trash", onChanged);
        } });
      }
    }
    return items;
  };
}

const hasFiles = (event: React.DragEvent) => Array.from(event.dataTransfer.types).includes("Files");
type Dragged = { id: string; accountId: string; name: string };

export function FileList({ files, accounts, layout = "list", dateField = "modifiedTime", onOpen, onChanged, onUploadTo }: ListProps) {
  const [dragging, setDragging] = useState<Dragged | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ file: DriveFile; anchor: MenuAnchor; trigger: HTMLElement | null } | null>(null);
  const [sharing, setSharing] = useState<DriveFile | null>(null);
  const [moving, setMoving] = useState<DriveFile | null>(null);
  const itemsFor = useFileMenu(onOpen, setSharing, setMoving, onChanged);
  const meta = (file: DriveFile) => [formatDate(file[dateField] ?? file.modifiedTime), !isFolder(file) && file.size ? formatBytes(file.size) : ""].filter(Boolean).join(", ");
  const fromButton = (file: DriveFile, event: React.MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    const box = event.currentTarget.getBoundingClientRect();
    setMenu({ file, anchor: { x: box.left, y: box.top, width: box.width, height: box.height }, trigger: event.currentTarget });
  };
  const fromPointer = (file: DriveFile, event: React.MouseEvent) => {
    event.preventDefault();
    setMenu({ file, anchor: { x: event.clientX, y: event.clientY }, trigger: null });
  };
  const keyOf = (file: DriveFile) => `${file.account.id}:${file.id}`;

  // Moving: any item in a drive with upload & sharing on can be dragged onto a folder of the same drive.
  const moveInto = async (item: Dragged, target: DriveFile) => {
    setDragging(null);
    try {
      await api(`/api/drive/files/${encodeURIComponent(item.id)}`, { method: "PATCH", body: JSON.stringify({ accountId: item.accountId, action: "move", destinationFolderId: realId(target) }) });
      showToast(`Moved “${item.name}” to “${target.name}”`);
      onChanged?.();
    } catch (reason) { showToast((reason as Error).message); }
  };
  const dragSource = (file: DriveFile) => file.account.accessLevel !== "full" || file.trashed ? {} : {
    draggable: true,
    onDragStart: (event: React.DragEvent) => { event.dataTransfer.setData("application/x-clouddock-item", file.id); event.dataTransfer.effectAllowed = "move"; setDragging({ id: file.id, accountId: file.account.id, name: file.name }); },
    onDragEnd: () => { setDragging(null); setOver(null); },
  };
  // Folders accept both a dragged item (move) and files or folders dragged in from the computer (upload into it).
  const dropTarget = (file: DriveFile) => {
    if (!isFolder(file) || file.trashed || file.account.accessLevel !== "full") return {};
    const key = keyOf(file);
    const canMove = () => Boolean(dragging) && dragging!.accountId === file.account.id && dragging!.id !== file.id;
    return {
      onDragOver: (event: React.DragEvent) => {
        const move = canMove();
        if (!move && !(!dragging && onUploadTo && hasFiles(event))) return;
        event.preventDefault();
        event.stopPropagation();
        event.dataTransfer.dropEffect = move ? "move" : "copy";
        if (over !== key) setOver(key);
      },
      onDragLeave: (event: React.DragEvent) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver((current) => current === key ? null : current); },
      onDrop: (event: React.DragEvent) => {
        setOver(null);
        if (dragging) {
          if (!canMove()) return;
          event.preventDefault();
          event.stopPropagation();
          void moveInto(dragging, file);
        } else if (onUploadTo && hasFiles(event)) {
          event.preventDefault();
          event.stopPropagation();
          onUploadTo(file, readDrop(event.dataTransfer));
        }
      },
    };
  };
  const stateClass = (file: DriveFile) => `${over === keyOf(file) ? " is-drop-target" : ""}${dragging?.id === file.id ? " is-dragging" : ""}`;
  const more = (file: DriveFile) => <button className="more-button" aria-label={`More actions for ${file.name}`} aria-haspopup="menu" onClick={(event) => fromButton(file, event)}><Ellipsis size={18} /></button>;

  return <>
    {layout === "grid"
      ? <ul className="file-grid">{files.map((file) => <li key={keyOf(file)} className={stateClass(file).trim()} onContextMenu={(event) => fromPointer(file, event)} {...dragSource(file)} {...dropTarget(file)}>
          <button className="grid-open" onClick={() => onOpen(file)}>
            <FileGlyph file={file} size={76} />
            <span className="grid-name">{file.name}</span>
            <span className="grid-meta"><i className="drive-dot" style={{ background: accountColor(accounts, file.account.id) }} />{meta(file)}</span>
          </button>
          <span className="grid-more">{more(file)}</span>
        </li>)}</ul>
      : <ul className="group-card file-list">{files.map((file) => <li className={`file-row${stateClass(file)}`} key={keyOf(file)} onContextMenu={(event) => fromPointer(file, event)} {...dragSource(file)} {...dropTarget(file)}>
          <button className="file-open" onClick={() => onOpen(file)}>
            <FileGlyph file={file} />
            <span className="row-text">
              <span className="row-title">{file.name}</span>
              <span className="row-detail"><i className="drive-dot" style={{ background: accountColor(accounts, file.account.id) }} /><span className="sr-only">{file.account.name}, </span>{meta(file)}</span>
            </span>
          </button>
          {more(file)}
        </li>)}</ul>}
    {menu && <PopoverMenu title={menu.file.name} items={itemsFor(menu.file)} anchor={menu.anchor} returnFocus={menu.trigger} onClose={() => setMenu(null)} />}
    {sharing && <ShareSheet file={sharing} onClose={() => setSharing(null)} />}
    {moving && <MoveSheet file={moving} account={accounts.find((item) => item.id === moving.account.id)} onClose={() => setMoving(null)} onMoved={() => onChanged?.()} />}
  </>;
}

const ACCESS_OPTIONS: { value: LinkAccess; title: string; detail: string; Icon: typeof Lock; color: string }[] = [
  { value: "private", title: "Private", detail: "Only people you’ve added in Google Drive can open it.", Icon: Lock, color: "#8e8e93" },
  { value: "link", title: "Anyone with the link", detail: "Anyone who has the link can view it. It isn’t listed in search.", Icon: Link2, color: "#0a84ff" },
  { value: "public", title: "Public", detail: "Anyone on the internet can find and view it, including through search.", Icon: Globe, color: "#30b457" },
];

type ShareState = { access: LinkAccess; known?: boolean; role: string | null; link: string | null; canShare: boolean };

export function ShareSheet({ file, onClose }: { file: DriveFile; onClose: () => void }) {
  const features = useFeatures();
  const id = realId(file);
  const base = `/api/drive/files/${encodeURIComponent(id)}/share`;
  const [state, setState] = useState<ShareState | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<LinkAccess | null>(null);

  useEffect(() => {
    let live = true;
    api<ShareState>(`${base}?accountId=${encodeURIComponent(file.account.id)}`).then((value) => { if (live) setState(value); }).catch((reason: Error) => { if (live) setError(reason.message); });
    return () => { live = false; };
  }, [base, file.account.id]);

  const readOnlyDrive = file.account.accessLevel !== "full";
  const editable = features.share && state?.canShare !== false && !readOnlyDrive;
  const change = async (access: LinkAccess) => {
    if (!state || busy || access === state.access || !editable) return;
    setBusy(access);
    setError("");
    try {
      setState(await api<ShareState>(base, { method: "PUT", body: JSON.stringify({ accountId: file.account.id, access }) }));
      showToast(access === "private" ? "Link turned off" : access === "link" ? "Anyone with the link can view" : "Now public");
    } catch (reason) { setError((reason as Error).message); }
    setBusy(null);
  };
  const link = state?.link ?? file.webViewLink ?? "";

  return <Sheet title="Share" onClose={onClose}>
    <div className="file-hero"><FileGlyph file={file} size={64} /><h3>{file.name}</h3><p>{file.account.name}</p></div>
    {error && <Notice>{error}</Notice>}
    {!features.share && <Notice>An administrator turned off sharing for your account.</Notice>}
    {features.share && readOnlyDrive && <Notice action="Turn on" onAction={() => startDriveAuth("full", file.account.id)}>This drive is view-only. Turn on upload & sharing to change who can open this link.</Notice>}
    {state && state.known === false && <Notice>Google didn’t let CloudNest read who can open this item, so the link setting shown may not be accurate.</Notice>}
    {state && !state.canShare && features.share && <Notice>You don’t have permission to change sharing for this item.</Notice>}
    <Group title="Link" footer={state?.access === "private" ? "This link only works for people who already have access in Google Drive." : state?.role && state.role !== "reader" ? "People with the link can also make changes. Change that in Google Drive." : undefined}>
      <div className="row link-row"><span className="link-text">{link || "No link available"}</span><button className="text-button strong" disabled={!link} onClick={() => void copyFileLink({ ...file, webViewLink: link })}>Copy</button></div>
    </Group>
    <Group title="Who can open the link">
      {state === null && !error ? <div className="row"><span className="row-main"><Spinner /></span></div> : ACCESS_OPTIONS.map(({ value, title, detail, Icon, color }) => <Row key={value}
        icon={<IconTile color={color}><Icon size={18} /></IconTile>} title={title} detail={detail}
        value={busy === value ? <Spinner /> : state?.access === value ? <Check size={20} aria-label="Selected" color="var(--tint)" /> : ""}
        disabled={!state || !editable || Boolean(busy)} onClick={() => void change(value)} />)}
    </Group>
  </Sheet>;
}

export function Notice({ children, action, onAction }: { children: string; action?: string; onAction?: () => void }) {
  return <div className="notice" role="alert"><TriangleAlert size={18} /><span>{children}</span>{action && <button className="text-button" onClick={onAction}>{action}</button>}</div>;
}

export function FileResults({ result, emptyIcon, emptyTitle, emptyText, ...list }: Omit<ListProps, "files"> & { result: ReturnType<typeof useFiles>; emptyIcon: React.ReactNode; emptyTitle: string; emptyText: string }) {
  if (result.loading) return <SkeletonRows />;
  return <>
    {result.error && <Notice action="Try again" onAction={result.files.length ? result.loadMore : result.retry}>{result.error}</Notice>}
    {result.failedAccounts.length > 0 && <Notice action="Try again" onAction={result.retry}>{`${result.failedAccounts.length === 1 ? "One drive" : "Some drives"} couldn’t be reached. Results are incomplete.`}</Notice>}
    {result.files.length > 0 ? <FileList files={result.files} onChanged={result.retry} {...list} />
      : !result.error && !result.hasMore && <Empty icon={emptyIcon} title={emptyTitle}><p>{emptyText}</p></Empty>}
    {result.hasMore && <button className="button button-tinted button-block" onClick={result.loadMore} disabled={result.loadingMore}>{result.loadingMore ? <Spinner /> : "Show more"}</button>}
  </>;
}

export function FileSheet({ file, onClose }: { file: DriveFile; onClose: () => void }) {
  const features = useFeatures();
  const [sharing, setSharing] = useState(false);
  const owner = file.owners?.[0];
  return <Sheet title="Info" onClose={onClose}>
    <div className="file-hero"><FileGlyph file={file} size={88} /><h3>{file.name}</h3><p>{kindOf(file).label}{file.size ? `, ${formatBytes(file.size)}` : ""}</p></div>
    <div className="button-row">
      {file.webViewLink && <a className="button button-filled" href={file.webViewLink} target="_blank" rel="noreferrer"><ExternalLink size={18} />Open in Drive</a>}
      {canDownload(file) && features.download && <a className="button button-tinted" href={downloadUrl(file)} download><Download size={18} />{EXPORTABLE.includes(file.mimeType) ? "Download PDF" : "Download"}</a>}
    </div>
    <div className="button-row">
      <button className="button button-tinted" onClick={() => void copyFileLink(file)}><Link2 size={18} />Copy link</button>
      <button className="button button-tinted" disabled={!features.share || file.capabilities?.canShare === false} onClick={() => setSharing(true)}><Share size={18} />Share</button>
    </div>
    <Group>
      <Row title="Drive" value={file.account.name} />
      <Row title="Account" value={file.account.email} />
      {owner && <Row title="Owner" value={owner.displayName || owner.emailAddress} />}
      {file.modifiedTime && <Row title="Modified" value={new Date(file.modifiedTime).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })} />}
    </Group>
    {sharing && <ShareSheet file={file} onClose={() => setSharing(false)} />}
  </Sheet>;
}
