import { Transform } from "node:stream";
import { FOLDER, GOOGLE_PREFIX, SHORTCUT, TRANSFER_CONVERSION } from "./drive-formats.mjs";

export class TransferError extends Error {
  constructor(code, message, details = {}) { super(message); this.code = code; this.details = details; }
}

const SOURCE_FIELDS = "id,name,mimeType,size,md5Checksum,trashed,capabilities(canDownload,canTrash,canDelete)";

/**
 * Copies one file from one Google account to another and, only when `move` is true, retires the source afterwards.
 * `source` and `destination` are googleapis Drive clients. Order of work:
 *   1 validate the source  2 validate the destination  3 transfer  4 verify at the destination  5 retire the source
 * The source is never changed before step 4 has succeeded. If step 3 or 4 fails, the partial copy that this call
 * created is removed and the source is left exactly as it was. The source is moved to Google's trash (recoverable),
 * not permanently deleted.
 */
export async function transferFile({ source, destination, fileId, destinationFolderId, move = false, maxBytes = Infinity }) {
  // 1. Source
  const meta = await guard("source_unavailable", () => source.files.get({ fileId, fields: SOURCE_FIELDS, supportsAllDrives: true }).then((r) => r.data));
  if (meta.trashed) throw new TransferError("source_trashed", "The file is in the trash.");
  if (meta.mimeType === FOLDER) throw new TransferError("unsupported", "Folders can’t be transferred between accounts.");
  if (meta.mimeType === SHORTCUT) throw new TransferError("unsupported", "Shortcuts can’t be transferred between accounts.");
  const native = meta.mimeType.startsWith(GOOGLE_PREFIX);
  if (native && !TRANSFER_CONVERSION[meta.mimeType]) throw new TransferError("unsupported", "This kind of Google file can’t be transferred between accounts.");
  if (meta.capabilities?.canDownload === false) throw new TransferError("source_forbidden", "Google doesn’t allow this file to be downloaded.");
  if (move && !(meta.capabilities?.canTrash || meta.capabilities?.canDelete)) throw new TransferError("move_not_allowed", "You can’t remove this file from the source drive, so it can’t be moved. Copy it instead.");
  const sourceSize = meta.size === undefined || meta.size === null ? null : Number(meta.size);
  if (sourceSize !== null && sourceSize > maxBytes) throw new TransferError("too_large", "The file is too large to transfer.");

  // 2. Destination
  const parent = await guard("destination_unavailable", () => destination.files.get({ fileId: destinationFolderId || "root", fields: "id,mimeType,trashed,capabilities(canAddChildren)", supportsAllDrives: true }).then((r) => r.data));
  if (parent.mimeType !== FOLDER || parent.trashed) throw new TransferError("destination_invalid", "The destination isn’t a usable folder.");
  if (parent.capabilities?.canAddChildren === false) throw new TransferError("destination_forbidden", "You can’t add files to that destination folder.");

  // 3. Transfer
  let bytes = 0;
  const limiter = new Transform({ transform(chunk, _e, done) { bytes += chunk.length; done(bytes > maxBytes ? new TransferError("too_large", "The file is too large to transfer.") : null, chunk); } });
  const exported = native ? TRANSFER_CONVERSION[meta.mimeType] : null;
  let created;
  try {
    const download = exported
      ? await source.files.export({ fileId, mimeType: exported }, { responseType: "stream" })
      : await source.files.get({ fileId, alt: "media", supportsAllDrives: true }, { responseType: "stream" });
    download.data.on("error", (error) => limiter.destroy(error));
    created = (await destination.files.create({
      requestBody: { name: meta.name, ...(native ? { mimeType: meta.mimeType } : {}), parents: [parent.id] },
      media: { mimeType: exported ?? meta.mimeType, body: download.data.pipe(limiter) },
      fields: "id,name,mimeType,size,md5Checksum,webViewLink",
      supportsAllDrives: true,
    })).data;
  } catch (error) {
    if (error instanceof TransferError) throw error;
    throw new TransferError("transfer_failed", "The transfer didn’t finish. The original file was not changed.");
  }

  // 4. Verify, using what Google reports for the new file, not what we think we sent.
  let verification;
  try {
    const check = (await destination.files.get({ fileId: created.id, fields: "id,name,mimeType,size,md5Checksum,trashed", supportsAllDrives: true })).data;
    verification = verify(meta, check, native);
  } catch { verification = null; }
  if (!verification) {
    await destination.files.delete({ fileId: created.id, supportsAllDrives: true }).catch(() => undefined);
    throw new TransferError("verification_failed", "The copy could not be verified, so it was removed. The original file was not changed.");
  }

  // 5. Retire the source, only on request
  let sourceDisposition = "kept";
  let warning;
  if (move) {
    try {
      await source.files.update({ fileId, requestBody: { trashed: true }, supportsAllDrives: true });
      sourceDisposition = "trashed";
    } catch {
      warning = "The file was copied, but the original could not be moved to the trash. It is still in the source drive.";
    }
  }
  return { file: created, verification, sourceDisposition, ...(warning ? { warning } : {}) };
}

function verify(meta, check, native) {
  if (!check?.id || check.trashed) return null;
  if (native) return check.mimeType === meta.mimeType ? "converted" : null;
  if (meta.md5Checksum && check.md5Checksum) return meta.md5Checksum === check.md5Checksum ? "md5" : null;
  if (meta.size !== undefined && meta.size !== null && check.size !== undefined && check.size !== null) return String(meta.size) === String(check.size) ? "size" : null;
  // Empty files report neither checksum nor size on some drives; accept only if both sides really are empty.
  return (meta.size === "0" || meta.size === 0) && (check.size === "0" || check.size === 0) ? "size" : null;
}

async function guard(code, run) {
  try { return await run(); }
  catch (error) {
    const status = Number(error?.response?.status ?? error?.code);
    throw new TransferError(status === 404 ? code : status === 403 ? code.replace("unavailable", "forbidden") : code, "Google didn’t allow access to that item.");
  }
}
