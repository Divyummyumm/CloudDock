"use client";

import { useState } from "react";
import { ChevronLeft, Folder as FolderIcon, FolderInput } from "lucide-react";
import { FOLDER_MIME } from "@/lib/drive-query.mjs";
import { api } from "@/lib/client/api";
import { accountName } from "@/lib/client/format";
import { showToast } from "@/lib/client/toast";
import type { DriveAccount, DriveFile, Folder } from "@/lib/client/types";
import { useFiles } from "@/lib/client/use-files";
import { Group, IconTile, Row, Sheet, SkeletonRows, Spinner } from "./ui";

/** Pick a folder in the same drive, going as deep as needed, then move the item there. */
export default function MoveSheet({ file, account, onClose, onMoved }: { file: DriveFile; account?: DriveAccount; onClose: () => void; onMoved: () => void }) {
  // The top of the drive is "root"; every step down is a folder id.
  const [trail, setTrail] = useState<Folder[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const here = trail.at(-1);
  const driveName = account ? accountName(account) : file.account.name;
  const result = useFiles({ view: "all_files", accountId: file.account.id, folderId: here?.id ?? "root", mimeType: FOLDER_MIME, sort: "name" });
  // A folder can't be moved into itself.
  const folders = result.files.filter((item) => item.id !== file.id);

  const move = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await api(`/api/drive/files/${encodeURIComponent(file.id)}`, { method: "PATCH", body: JSON.stringify({ accountId: file.account.id, action: "move", destinationFolderId: here?.id ?? "root" }) });
      showToast(`Moved “${file.name}” to “${here?.name ?? driveName}”`);
      onMoved();
      onClose();
    } catch (reason) { setError((reason as Error).message); setBusy(false); }
  };

  return <Sheet title={`Move “${file.name}”`} onClose={onClose}>
    {error && <p className="notice" role="alert">{error}</p>}
    <Group title="Destination" footer={trail.length ? undefined : `Open a folder to go inside it. Only folders in ${driveName} are shown.`}>
      {trail.length > 0 && <Row icon={<IconTile color="var(--fill)"><ChevronLeft size={18} /></IconTile>} title={trail.length > 1 ? trail[trail.length - 2].name : driveName} detail="Go back" onClick={() => setTrail((list) => list.slice(0, -1))} />}
      <Row tone="tint" icon={<IconTile color="#0a84ff"><FolderInput size={18} /></IconTile>} title={`Move here: ${here?.name ?? driveName}`} value={busy ? <Spinner /> : ""} disabled={busy} onClick={() => void move()} />
    </Group>
    <Group title="Folders">
      {result.loading ? <SkeletonRows count={4} />
        : result.error ? <Row title={result.error} detail="Try again" onClick={result.retry} />
        : folders.length === 0 && !result.hasMore ? <Row title="No folders here" detail="You can still move the item to this location." />
        : folders.map((item) => <Row key={item.id} icon={<IconTile color="#32a9f5"><FolderIcon size={18} /></IconTile>} title={item.name} chevron disabled={busy} onClick={() => setTrail((list) => [...list, { id: item.id, name: item.name }])} />)}
      {result.hasMore && <Row tone="tint" title={result.loadingMore ? "Loading…" : "Show more"} disabled={result.loadingMore} onClick={result.loadMore} />}
    </Group>
  </Sheet>;
}
