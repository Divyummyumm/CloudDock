"use client";

export type UploadTarget = { accountId: string; folderId?: string };

/** Streams one file to /api/drive/upload and reports progress. Returns a promise plus a way to cancel. */
export function uploadFile(file: File, target: UploadTarget, onProgress: (fraction: number) => void) {
  const xhr = new XMLHttpRequest();
  const promise = new Promise<void>((resolve, reject) => {
    const params = new URLSearchParams({ accountId: target.accountId, name: file.name });
    if (target.folderId) params.set("folderId", target.folderId);
    xhr.open("POST", `/api/drive/upload?${params}`);
    xhr.upload.onprogress = (event) => { if (event.lengthComputable) onProgress(event.loaded / event.total); };
    xhr.onerror = () => reject(new Error("The connection was lost. Try again."));
    xhr.onabort = () => reject(new Error("Cancelled"));
    xhr.onload = () => {
      if (xhr.status === 401) { window.location.assign("/login"); return; }
      if (xhr.status >= 200 && xhr.status < 300) { onProgress(1); resolve(); return; }
      let message = xhr.status === 413 ? "That file is too large." : xhr.status === 429 ? "Too many uploads. Wait a minute, then try again." : "Upload failed. Try again.";
      try { message = (JSON.parse(xhr.responseText) as { error?: string }).error ?? message; } catch { /* keep the default */ }
      reject(Object.assign(new Error(message), { status: xhr.status }));
    };
    xhr.send(file);
  });
  return { promise, abort: () => xhr.abort() };
}
