"use client";

import { useState } from "react";
import { ArrowUpDown, Check, Clock, Folder as FolderIcon, FolderPlus, HardDrive, LayoutGrid, List, Plus, Search, Star, Trash2, Upload, Users, X } from "lucide-react";
import { DOCUMENTS_FILTER, type OwnerFilter, type SortKey } from "@/lib/drive-query.mjs";
import { accountColor, accountName, formatBytes, VIEW_TITLES } from "@/lib/client/format";
import { goBack, navigate } from "@/lib/client/router";
import { useFileLayout, useSortOrder } from "@/lib/client/store";
import type { DriveAccount, DriveFile, Route, StorageInfo, View } from "@/lib/client/types";
import { useFiles } from "@/lib/client/use-files";
import { useDragAutoScroll } from "@/lib/client/auto-scroll";
import { readDrop } from "@/lib/client/upload-tree";
import { PopoverMenu, type MenuAnchor } from "./menu";
import { FileList, FileResults, FileSheet, Notice, openFile, realId } from "./files";
import NewFolderSheet from "./new-folder-sheet";
import type { UploadDestination } from "./upload-sheet";
import { Empty, Group, IconTile, Row, Screen, SkeletonRows } from "./ui";

export const connectDrive = () => window.location.assign("/api/auth/google");

export const LOCATIONS: { view: View; color: string; Icon: typeof Clock }[] = [
  { view: "recent", color: "#0a84ff", Icon: Clock },
  { view: "starred", color: "#ff9f0a", Icon: Star },
  { view: "shared_with_me", color: "#30b457", Icon: Users },
  { view: "trash", color: "#8e8e93", Icon: Trash2 },
];

function ConnectPrompt() {
  return <Empty icon={<HardDrive size={34} />} title="Connect your first drive">
    <p>See and upload files across all your Google accounts in one place, and choose who can open each link.</p>
    <button className="button button-filled" onClick={connectDrive}><Plus size={18} />Connect Google Drive</button>
  </Empty>;
}

function StorageCard({ accounts, storage }: { accounts: DriveAccount[]; storage: StorageInfo | null | "error" }) {
  if (storage === "error") return <Notice>Storage details couldn’t be loaded.</Notice>;
  if (!storage) return <div className="storage-card"><span className="skeleton" style={{ width: "45%", height: 26 }} /><span className="skeleton" style={{ height: 18 }} /><span className="skeleton short" /></div>;
  const used = storage.accounts.reduce((sum, item) => sum + Number(item.usage ?? 0), 0);
  const known = storage.accounts.filter((item) => !item.error);
  // Unlimited plans report no limit, so a "free space" figure would be wrong.
  const limit = known.length > 0 && known.every((item) => item.limit) ? known.reduce((sum, item) => sum + Number(item.limit), 0) : null;
  const scale = Math.max(limit ?? used, used, 1);
  return <div className="storage-card">
    <p className="storage-total"><strong>{formatBytes(used)}</strong><span>{limit ? `of ${formatBytes(limit)} used` : "used"}</span></p>
    <div className="storage-bar" aria-hidden="true">{known.map((item) => Number(item.usage) > 0 && <i key={item.accountId} style={{ width: `${(Number(item.usage) / scale) * 100}%`, background: accountColor(accounts, item.accountId) }} />)}</div>
    <ul className="storage-legend">{storage.accounts.map((item) => <li key={item.accountId}><i className="drive-dot" style={{ background: accountColor(accounts, item.accountId) }} /><span>{item.name}</span><em>{item.error ? "Unavailable" : formatBytes(item.usage)}</em></li>)}</ul>
    <p className="storage-note">Includes Gmail and Photos, as reported by Google.</p>
  </div>;
}

export function HomeScreen({ accounts, storage, firstName, onUpload }: { accounts: DriveAccount[]; storage: StorageInfo | null | "error"; firstName: string; onUpload?: () => void }) {
  const connected = accounts.filter((account) => account.connectionStatus === "connected");
  const expired = accounts.length - connected.length;
  const recent = useFiles(connected.length ? { view: "recent", pageSize: 24 } : null);
  const [selected, setSelected] = useState<DriveFile | null>(null);
  return <Screen title="Summary">
    <p className="greeting">Hi {firstName}.</p>
    {onUpload && <button className="button button-filled home-upload" onClick={onUpload}><Upload size={18} />Upload files</button>}
    {expired > 0 && <Notice action="Fix" onAction={() => navigate({ screen: "settings" })}>{`${expired === 1 ? "A drive needs" : `${expired} drives need`} to be reconnected.`}</Notice>}
    {accounts.length === 0 ? <ConnectPrompt /> : <div className="home-columns">
      <section className="group"><h2 className="group-title">Storage</h2><StorageCard accounts={accounts} storage={storage} /></section>
      <section className="group">
        <div className="group-heading"><h2 className="group-title">Recently opened</h2>{recent.files.length > 0 && <button className="text-button" onClick={() => navigate({ screen: "files", view: "recent", path: [] })}>See all</button>}</div>
        {recent.loading ? <SkeletonRows count={5} />
          : recent.error ? <Notice action="Try again" onAction={recent.retry}>{recent.error}</Notice>
          : recent.files.length ? <FileList files={recent.files.slice(0, 6)} accounts={accounts} dateField="viewedByMeTime" onOpen={(file) => openFile(file, { view: "all_files", path: [] }, setSelected)} />
          : <div className="group-card"><Row title="Nothing opened recently" /></div>}
      </section>
    </div>}
    {selected && <FileSheet file={selected} onClose={() => setSelected(null)} />}
  </Screen>;
}

export function BrowseScreen({ accounts }: { accounts: DriveAccount[] }) {
  return <Screen title="Browse">
    <Group title="Drives" footer={accounts.length ? "Each drive keeps its colour throughout CloudNest." : undefined}>
      {accounts.length > 0 && <Row icon={<IconTile color="#0a84ff"><FolderIcon size={18} /></IconTile>} title="All Files" chevron onClick={() => navigate({ screen: "files", view: "all_files", path: [] })} />}
      {accounts.map((account) => <Row key={account.id}
        icon={<IconTile color={accountColor(accounts, account.id)}><HardDrive size={18} /></IconTile>}
        title={accountName(account)}
        detail={account.connectionStatus === "connected" ? account.email : "Reconnect required"}
        chevron
        onClick={() => account.connectionStatus === "connected" ? navigate({ screen: "files", view: "all_files", accountId: account.id, path: [] }) : navigate({ screen: "settings" })} />)}
      <Row tone="tint" icon={<IconTile color="var(--fill)"><Plus size={18} color="var(--tint)" /></IconTile>} title="Connect Google Drive" onClick={connectDrive} />
    </Group>
    <Group title="Collections">
      {LOCATIONS.map(({ view, color, Icon }) => <Row key={view} icon={<IconTile color={color}><Icon size={18} /></IconTile>} title={VIEW_TITLES[view]} chevron onClick={() => navigate({ screen: "files", view, path: [] })} />)}
    </Group>
  </Screen>;
}

const TYPES = [
  { value: "", label: "All" },
  { value: "application/vnd.google-apps.folder", label: "Folders" },
  { value: DOCUMENTS_FILTER, label: "Documents" },
  { value: "application/pdf", label: "PDFs" },
  { value: "image/", label: "Images" },
  { value: "video/", label: "Videos" },
  { value: "application/vnd.google-apps.document", label: "Docs" },
  { value: "application/vnd.google-apps.spreadsheet", label: "Sheets" },
  { value: "application/vnd.google-apps.presentation", label: "Slides" },
];

const OWNERS: { value: "" | OwnerFilter; label: string }[] = [{ value: "", label: "Everything" }, { value: "me", label: "Owned by me" }, { value: "others", label: "Shared with me" }];

const SORTS: { value: SortKey; group: string; label: string }[] = [
  { value: "modified", group: "Date modified", label: "Newest first" }, { value: "modified_asc", group: "Date modified", label: "Oldest first" },
  { value: "name", group: "Name", label: "A to Z" }, { value: "name_desc", group: "Name", label: "Z to A" },
  { value: "size", group: "Size", label: "Largest first" }, { value: "size_asc", group: "Size", label: "Smallest first" },
];

function Chips({ label, value, options, onChange }: { label: string; value: string; options: { value: string; label: string; color?: string }[]; onChange: (value: string) => void }) {
  return <div className="chips" role="group" aria-label={label}>{options.map((option) => <button key={option.value} aria-pressed={option.value === value} onClick={() => onChange(option.value)}>
    {option.color && <i className="drive-dot" style={{ background: option.color }} />}{option.label}
  </button>)}</div>;
}

export function FilesScreen({ route, accounts, onUpload }: { route: Extract<Route, { screen: "files" }>; accounts: DriveAccount[]; onUpload?: (destination: UploadDestination) => void }) {
  const { view, accountId, path } = route;
  const folder = path.at(-1);
  const [type, setType] = useState("");
  const [sort, setSort] = useSortOrder();
  const [layout, setLayout] = useFileLayout();
  const [sortMenu, setSortMenu] = useState<{ anchor: MenuAnchor; trigger: HTMLElement } | null>(null);
  const [owner, setOwner] = useState<"" | OwnerFilter>("");
  const [creating, setCreating] = useState(false);
  useDragAutoScroll();
  const [over, setOver] = useState(false);
  const [selected, setSelected] = useState<DriveFile | null>(null);
  const result = useFiles({ view, accountId, folderId: folder?.id, mimeType: type, owner: owner || undefined, sort });
  const account = accounts.find((item) => item.id === accountId);
  const rootTitle = view === "all_files" && account ? accountName(account) : VIEW_TITLES[view];
  const backLabel = path.length > 1 ? path[path.length - 2].name : path.length ? rootTitle : "Browse";
  const sortable = view !== "recent" || Boolean(folder);
  // Folders and uploads only make sense in the file tree; a read-only drive can't receive them.
  const writable = view === "all_files" && (!account || account.accessLevel === "full");
  const canDropHere = Boolean(onUpload) && writable;
  const filtered = Boolean(type || owner);

  return <Screen
    title={folder?.name ?? rootTitle}
    back={{ label: backLabel, onClick: () => goBack({ screen: "browse" }) }}
    actions={<>
      {onUpload && writable && <button className="nav-icon" aria-label="New folder" onClick={() => setCreating(true)}><FolderPlus size={20} /></button>}
      {onUpload && view !== "trash" && <button className="nav-icon" aria-label="Upload files" onClick={() => onUpload({ accountId, folder })}><Upload size={20} /></button>}
      {sortable && <button className="nav-pill" aria-haspopup="menu" aria-label="Sort" onClick={(event) => { const box = event.currentTarget.getBoundingClientRect(); setSortMenu({ anchor: { x: box.left, y: box.top, width: box.width, height: box.height }, trigger: event.currentTarget }); }}><ArrowUpDown size={18} /><span>Sort</span></button>}
      <button className="nav-icon" aria-label={layout === "list" ? "Show as grid" : "Show as list"} onClick={() => setLayout(layout === "list" ? "grid" : "list")}>{layout === "list" ? <LayoutGrid size={20} /> : <List size={22} />}</button>
    </>}>
    {view === "all_files" && !folder && accounts.length > 1 && <Chips label="Drive" value={accountId ?? ""}
      options={[{ value: "", label: "All drives" }, ...accounts.filter((item) => item.connectionStatus === "connected").map((item) => ({ value: item.id, label: accountName(item), color: accountColor(accounts, item.id) }))]}
      onChange={(id) => navigate({ screen: "files", view, accountId: id || undefined, path: [] }, { replace: true })} />}
    {view === "all_files" && <Chips label="Owner" value={owner} options={OWNERS} onChange={(value) => setOwner(value as "" | OwnerFilter)} />}
    <Chips label="File type" value={type} options={TYPES} onChange={setType} />
    {accounts.length === 0 ? <ConnectPrompt /> : <div className={`drop-area${over ? " is-over" : ""}`}
      onDragOver={(event) => { if (canDropHere && Array.from(event.dataTransfer.types).includes("Files")) { event.preventDefault(); event.dataTransfer.dropEffect = "copy"; if (!over) setOver(true); } }}
      onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false); }}
      onDrop={(event) => { setOver(false); if (canDropHere && Array.from(event.dataTransfer.types).includes("Files")) { event.preventDefault(); onUpload!({ accountId, folder, dropped: readDrop(event.dataTransfer) }); } }}>
      <FileResults result={result} accounts={accounts} layout={layout}
        dateField={view === "recent" && !folder ? "viewedByMeTime" : "modifiedTime"}
        onOpen={(file) => openFile(file, { view, path }, setSelected)}
        onUploadTo={canDropHere ? (target, dropped) => onUpload!({ accountId: target.account.id, folder: { id: realId(target), name: target.name }, dropped }) : undefined}
        emptyIcon={<FolderIcon size={34} />} emptyTitle={filtered ? "Nothing matches" : "No files"}
        emptyText={filtered ? "Choose Everything and All to see everything here." : view === "trash" ? "Your Drive trash is empty." : view === "starred" ? "Star a file in Google Drive and it appears here." : canDropHere ? "Drop files or folders here to upload them." : "There’s nothing here yet."} />
    </div>}
    {creating && <NewFolderSheet accounts={accounts} accountId={accountId} parent={folder} onClose={() => setCreating(false)} onCreated={result.retry} />}
    {sortMenu && <PopoverMenu title="Sort by" anchor={sortMenu.anchor} returnFocus={sortMenu.trigger} onClose={() => setSortMenu(null)}
      items={SORTS.map((option, index) => ({ label: `${option.group}: ${option.label}`, divider: index > 0 && SORTS[index - 1].group !== option.group, icon: option.value === sort ? <Check size={16} /> : <span style={{ width: 16 }} />, onSelect: () => setSort(option.value) }))} />}
    {selected && <FileSheet file={selected} onClose={() => setSelected(null)} />}
  </Screen>;
}

export function SearchScreen({ accounts, query, setQuery }: { accounts: DriveAccount[]; query: string; setQuery: (value: string) => void }) {
  const [scope, setScope] = useState("");
  const [selected, setSelected] = useState<DriveFile | null>(null);
  const trimmed = query.trim();
  const result = useFiles(trimmed ? { q: trimmed, accountId: scope } : null);
  return <Screen title="Search">
    <div className="search-field">
      <Search size={18} aria-hidden="true" />
      <input id="drive-search" type="search" aria-label="Search all drives" placeholder="Names and contents" value={query} maxLength={200} autoComplete="off" enterKeyHint="search" onChange={(event) => setQuery(event.target.value)} />
      {query && <button aria-label="Clear search" onClick={() => setQuery("")}><X size={12} strokeWidth={3} /></button>}
    </div>
    {accounts.length > 1 && <Chips label="Search in" value={scope} onChange={setScope} options={[{ value: "", label: "All drives" }, ...accounts.filter((item) => item.connectionStatus === "connected").map((item) => ({ value: item.id, label: accountName(item), color: accountColor(accounts, item.id) }))]} />}
    {accounts.length === 0 ? <ConnectPrompt />
      : !trimmed ? <Empty icon={<Search size={34} />} title="Search every drive at once"><p>Finds words in file names and inside documents.</p></Empty>
      : <FileResults result={result} accounts={accounts} onOpen={(file) => openFile(file, { view: "all_files", path: [] }, setSelected)}
          emptyIcon={<Search size={34} />} emptyTitle="No results" emptyText={`Nothing matches “${trimmed}”. Check the spelling or try a shorter word.`} />}
    {selected && <FileSheet file={selected} onClose={() => setSelected(null)} />}
  </Screen>;
}
