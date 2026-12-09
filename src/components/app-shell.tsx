"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CircleUser, Folder, HardDrive, LayoutGrid, Search, Settings, Shield, Upload } from "lucide-react";
import { accountColor, accountName, VIEW_TITLES } from "@/lib/client/format";
import { goBack, navigate, useRoute } from "@/lib/client/router";
import { FeatureContext } from "@/lib/client/features";
import { useTheme } from "@/lib/client/store";
import type { DriveAccount, Identity, Route, StorageInfo } from "@/lib/client/types";
import AdminPanel from "./admin-panel";
import { BrowseScreen, FilesScreen, HomeScreen, LOCATIONS, SearchScreen } from "./screens";
import { Avatar, SettingsScreen } from "./settings";
import UploadSheet, { type UploadDestination } from "./upload-sheet";
import { AppMark, Empty, Screen, Spinner } from "./ui";

const TABS = [
  { screen: "home", label: "Summary", Icon: LayoutGrid },
  { screen: "browse", label: "Browse", Icon: Folder },
  { screen: "search", label: "Search", Icon: Search },
  { screen: "settings", label: "Settings", Icon: Settings },
] as const;

const DRIVE_MESSAGES: Record<string, string> = {
  connected: "Drive connected (read-only)",
  full: "Upload & sharing turned on for this drive",
  failed: "Google Drive wasn’t connected. Try again.",
  permission: "Allow access to Drive files on Google’s screen, then try again.",
  unavailable: "Google Drive isn’t set up on this server yet.",
};

export default function AppShell() {
  const route = useRoute();
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [accounts, setAccounts] = useState<DriveAccount[]>([]);
  const [storage, setStorage] = useState<StorageInfo | null | "error">(null);
  const [failed, setFailed] = useState(false);
  const [message, setMessage] = useState("");
  const [query, setQuery] = useState("");
  const [upload, setUpload] = useState<UploadDestination | null>(null);
  const [refresh, setRefresh] = useState(0);
  const timer = useRef(0);
  const [theme, setTheme] = useTheme();

  const toast = useCallback((text: string) => {
    window.clearTimeout(timer.current);
    setMessage(text);
    timer.current = window.setTimeout(() => setMessage(""), 4000);
  }, []);

  useEffect(() => {
    const onToast = (event: Event) => toast(String((event as CustomEvent).detail ?? ""));
    window.addEventListener("cd-toast", onToast);
    return () => window.removeEventListener("cd-toast", onToast);
  }, [toast]);

  const loadDrives = useCallback(async (known?: Promise<Response>) => {
    // Storage asks Google for every drive, so start it right away; it fills in after the screen is usable.
    void fetch("/api/drive/storage", { cache: "no-store" })
      .then(async (result) => setStorage(result.ok ? await result.json() : "error"))
      .catch(() => setStorage("error"));
    const response = await (known ?? fetch("/api/google/accounts", { cache: "no-store" }));
    if (!response.ok) throw new Error("Your drives couldn’t be loaded.");
    const { accounts: list } = (await response.json()) as { accounts: DriveAccount[] };
    setAccounts(list);
  }, []);

  useEffect(() => {
    void (async () => {
      try {
        // Profile and drives are independent, so ask for both at once instead of one after the other.
        const drivesRequest = fetch("/api/google/accounts", { cache: "no-store" });
        const response = await fetch("/api/auth/me", { cache: "no-store" });
        if (!response.ok) throw new Error();
        const { user } = (await response.json()) as { user: Identity | null };
        if (!user) { window.location.replace("/login"); return; }
        await loadDrives(drivesRequest);
        setIdentity(user);
        const url = new URL(window.location.href);
        const outcome = url.searchParams.get("drive");
        if (outcome) {
          url.searchParams.delete("drive");
          window.history.replaceState(window.history.state, "", url);
          if (DRIVE_MESSAGES[outcome]) toast(DRIVE_MESSAGES[outcome]);
        }
      } catch { setFailed(true); }
    })();
  }, [loadDrives, toast]);

  // "Automatic" appearance follows the system while the app is open.
  useEffect(() => {
    if (theme !== "auto") return;
    const media = window.matchMedia("(prefers-color-scheme: light)");
    const apply = () => setTheme("auto");
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [theme, setTheme]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        navigate({ screen: "search" });
        window.setTimeout(() => document.getElementById("drive-search")?.focus(), 0);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (failed) return <main className="center-page"><Empty icon={<CircleUser size={34} />} title="CloudNest can’t load"><p>The server didn’t respond. Check your connection and try again.</p><button className="button button-filled" onClick={() => window.location.reload()}>Try again</button></Empty></main>;
  if (!identity) return <main className="center-page"><Spinner /></main>;

  const activeTab = route.screen === "files" ? "browse" : route.screen === "admin" ? "settings" : route.screen;
  const go = (next: Route) => navigate(next);

  const canUpload = identity.features.upload && accounts.some((account) => account.connectionStatus === "connected");
  const openUpload = (destination: UploadDestination = {}) => setUpload(destination);

  return <FeatureContext.Provider value={identity.features}><div className="shell">
    <nav className="sidebar" aria-label="Main">
      <div className="brand"><AppMark size={30} />CloudNest</div>
      {canUpload && <button className="sidebar-upload" onClick={() => openUpload(route.screen === "files" ? { accountId: route.accountId, folder: route.path.at(-1) } : {})}><Upload size={20} />Upload files</button>}
      {TABS.slice(0, 3).map(({ screen, label, Icon }) => <button key={screen} aria-current={route.screen === screen ? "page" : undefined} onClick={() => go({ screen })}><Icon size={20} />{label}</button>)}
      <p>Drives</p>
      {accounts.filter((account) => account.connectionStatus === "connected").map((account) => <button key={account.id} aria-current={route.screen === "files" && route.view === "all_files" && route.accountId === account.id ? "page" : undefined} onClick={() => go({ screen: "files", view: "all_files", accountId: account.id, path: [] })}><HardDrive size={20} style={{ color: accountColor(accounts, account.id) }} /><span>{accountName(account)}</span></button>)}
      <button aria-current={route.screen === "files" && route.view === "all_files" && !route.accountId ? "page" : undefined} onClick={() => go({ screen: "files", view: "all_files", path: [] })}><Folder size={20} />All Files</button>
      <p>Collections</p>
      {LOCATIONS.map(({ view, Icon }) => <button key={view} aria-current={route.screen === "files" && route.view === view ? "page" : undefined} onClick={() => go({ screen: "files", view, path: [] })}><Icon size={20} />{VIEW_TITLES[view]}</button>)}
      {identity.isAdmin && <button aria-current={route.screen === "admin" ? "page" : undefined} onClick={() => go({ screen: "admin" })}><Shield size={20} />Admin</button>}
      <button className="sidebar-account" aria-current={activeTab === "settings" ? "page" : undefined} onClick={() => go({ screen: "settings" })}><Avatar identity={identity} size={28} /><span>{identity.discordGlobalName || identity.discordUsername}</span><Settings size={18} /></button>
    </nav>

    <main className="content">
      {route.screen === "home" && <HomeScreen onUpload={canUpload ? () => openUpload() : undefined} accounts={accounts} storage={storage} firstName={(identity.discordGlobalName || identity.discordUsername).split(" ")[0]} />}
      {route.screen === "browse" && <BrowseScreen accounts={accounts} />}
      {route.screen === "files" && <FilesScreen key={`${route.view}:${route.accountId}:${route.path.at(-1)?.id}:${refresh}`} route={route} accounts={accounts} onUpload={canUpload ? openUpload : undefined} />}
      {route.screen === "search" && <SearchScreen accounts={accounts} query={query} setQuery={setQuery} />}
      {route.screen === "settings" && <SettingsScreen identity={identity} accounts={accounts} onChanged={loadDrives} toast={toast} />}
      {route.screen === "admin" && <Screen title="Admin" wide back={{ label: "Settings", onClick: () => goBack({ screen: "settings" }) }}><AdminPanel /></Screen>}
    </main>

    <nav className="tabbar" aria-label="Tabs">
      {TABS.map(({ screen, label, Icon }) => <button key={screen} aria-current={activeTab === screen ? "page" : undefined} onClick={() => go({ screen })}><Icon size={24} /><span>{label}</span></button>)}
    </nav>

    {upload && <UploadSheet accounts={accounts} destination={upload} onClose={() => setUpload(null)} onUploaded={() => { setRefresh((value) => value + 1); toast("Upload finished"); }} />}

    <div className="toast-region" aria-live="polite">{message && <button className="toast" onClick={() => setMessage("")}>{message}</button>}</div>
  </div></FeatureContext.Provider>;
}
