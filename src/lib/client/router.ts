"use client";

import { useSyncExternalStore } from "react";
import type { Route } from "./types";

// Screens live in browser history so Back and the iOS edge swipe behave like an app.
const listeners = new Set<() => void>();
const HOME: Route = { screen: "home" };
let cached: Route | null = null;

function read(): Route {
  if (cached) return cached;
  const saved = window.history.state?.cd as Route | undefined;
  const hash = window.location.hash.slice(1);
  cached = saved ?? (hash === "browse" || hash === "search" || hash === "settings" || hash === "admin" ? { screen: hash } : HOME);
  return cached;
}

function emit() { listeners.forEach((listener) => listener()); }

function subscribe(listener: () => void) {
  const onPop = () => { cached = null; listener(); };
  listeners.add(listener);
  window.addEventListener("popstate", onPop);
  return () => { listeners.delete(listener); window.removeEventListener("popstate", onPop); };
}

export function navigate(route: Route, { replace = false } = {}) {
  const depth = (window.history.state?.cdDepth as number | undefined) ?? 0;
  const state = { cd: route, cdDepth: replace ? depth : depth + 1 };
  const url = `${window.location.pathname}#${route.screen}`;
  if (replace) window.history.replaceState(state, "", url);
  else window.history.pushState(state, "", url);
  cached = route;
  emit();
  window.scrollTo(0, 0);
}

export function goBack(fallback: Route) {
  if (window.history.state?.cdDepth > 0) window.history.back();
  else navigate(fallback, { replace: true });
}

export function useRoute() {
  return useSyncExternalStore(subscribe, read, () => HOME);
}
