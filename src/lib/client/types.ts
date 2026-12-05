export type Identity = { id: string; discordId: string; discordUsername: string; discordGlobalName: string | null; discordAvatar: string | null; isAdmin: boolean; features: Features };
export type Features = { upload: boolean; share: boolean; download: boolean };
export type LinkAccess = "private" | "link" | "public";
export type AccessLevel = "read" | "full";
export type DriveAccount = { id: string; email: string; displayName: string | null; avatar: string | null; customName: string | null; connectionStatus: string; accessLevel: AccessLevel };
export type DriveFile = {
  id: string; name: string; mimeType: string; size?: string | null; quotaBytesUsed?: string | null;
  starred?: boolean | null; trashed?: boolean | null;
  modifiedTime?: string | null; viewedByMeTime?: string | null; webViewLink?: string | null;
  shortcutDetails?: { targetId?: string | null; targetMimeType?: string | null } | null;
  owners?: { displayName?: string | null; emailAddress?: string | null }[];
  capabilities?: { canShare?: boolean | null } | null;
  account: { id: string; email: string; name: string; accessLevel?: string };
};
export type StorageInfo = {
  accounts: { accountId: string; name: string; limit: string | null; usage: string | null; error: string | null }[];
  combinedUsage: string;
};
export type View = "all_files" | "recent" | "starred" | "shared_with_me" | "trash";
export type Folder = { id: string; name: string };
export type Route =
  | { screen: "home" | "browse" | "search" | "settings" | "admin" }
  | { screen: "files"; view: View; accountId?: string; path: Folder[] };
