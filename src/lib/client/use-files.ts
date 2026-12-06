"use client";

import { useCallback, useEffect, useState } from "react";
import { fileComparator, type OwnerFilter, type SortKey } from "@/lib/drive-query.mjs";
import { api } from "./api";
import type { DriveFile, View } from "./types";

export type FileQuery = { view?: View; accountId?: string; folderId?: string; q?: string; mimeType?: string; owner?: OwnerFilter; sort?: SortKey; pageSize?: number };
type Page = { files: DriveFile[]; nextPageToken: string | null; accountsWithErrors: string[] };
type State = Page & { key: string; error: string; loadingMore: boolean };

export function useFiles(query: FileQuery | null) {
  const params = new URLSearchParams();
  if (query) for (const [name, value] of Object.entries({ pageSize: 60, ...query })) if (value) params.set(name, String(value));
  const search = params.toString();
  const [attempt, setAttempt] = useState(0);
  const key = `${search}#${attempt}`;
  const [state, setState] = useState<State>({ key: "", files: [], nextPageToken: null, accountsWithErrors: [], error: "", loadingMore: false });

  useEffect(() => {
    if (!search) return;
    const controller = new AbortController();
    const delay = new URLSearchParams(search).has("q") ? 300 : 0;
    const timer = window.setTimeout(() => {
      api<Page>(`/api/drive/files?${search}`, { signal: controller.signal })
        .then((page) => setState({ ...page, key, error: "", loadingMore: false }))
        .catch((error: Error) => { if (!controller.signal.aborted) setState({ key, files: [], nextPageToken: null, accountsWithErrors: [], error: error.message, loadingMore: false }); });
    }, delay);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [search, key]);

  const loading = Boolean(search) && state.key !== key;
  const loadMore = useCallback(async () => {
    if (!state.nextPageToken || state.loadingMore || state.key !== key) return;
    setState((current) => ({ ...current, loadingMore: true, error: "" }));
    const next = new URLSearchParams(search);
    next.set("pageToken", state.nextPageToken);
    try {
      const page = await api<Page>(`/api/drive/files?${next}`);
      // Ignore the response if the person has moved to another list meanwhile.
      setState((current) => {
        if (current.key !== key) return current;
        const files = [...current.files, ...page.files];
        if (!next.has("q")) files.sort(fileComparator(Object.fromEntries(next)));
        return { ...current, ...page, files, loadingMore: false };
      });
    } catch (error) {
      setState((current) => current.key === key ? { ...current, loadingMore: false, error: (error as Error).message } : current);
    }
  }, [state.nextPageToken, state.loadingMore, state.key, key, search]);

  return {
    files: loading ? [] : state.files,
    hasMore: !loading && Boolean(state.nextPageToken),
    failedAccounts: loading ? [] : state.accountsWithErrors,
    error: loading ? "" : state.error,
    loading, loadingMore: state.loadingMore, loadMore,
    retry: () => setAttempt((value) => value + 1),
  };
}
