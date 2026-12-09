"use client";

import { useSyncExternalStore } from "react";

/** A small per-browser preference. Storage can be unavailable, so it is only a convenience. */
export function createPreference<T extends string>(key: string, fallback: T, onChange?: (value: T) => void) {
  const listeners = new Set<() => void>();
  let memory: T | null = null;
  const read = (): T => {
    if (memory) return memory;
    try { return (window.localStorage.getItem(key) as T | null) ?? fallback; } catch { return fallback; }
  };
  const write = (value: T) => {
    memory = value;
    try { window.localStorage.setItem(key, value); } catch { /* private mode */ }
    onChange?.(value);
    listeners.forEach((listener) => listener());
  };
  const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
  return function usePreference() {
    return [useSyncExternalStore(subscribe, read, () => fallback), write] as const;
  };
}

export type Theme = "dark" | "light" | "auto";

export const useTheme = createPreference<Theme>("cd-theme", "dark", (theme) => {
  const light = theme === "light" || (theme === "auto" && window.matchMedia("(prefers-color-scheme: light)").matches);
  document.documentElement.dataset.theme = light ? "light" : "dark";
});

export const useSortOrder = createPreference<"modified" | "modified_asc" | "name" | "name_desc" | "size" | "size_asc">("cd-sort", "modified");

export const useFileLayout = createPreference<"list" | "grid">("cd-layout", "list");
