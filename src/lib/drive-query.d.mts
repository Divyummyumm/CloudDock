export type SortKey = "modified" | "name" | "size";
export type ListOptions = { view?: string; folderId?: string; q?: string; mimeType?: string; sort?: SortKey };
type Sortable = { name?: string | null; mimeType?: string | null; size?: string | null; quotaBytesUsed?: string | null; modifiedTime?: string | null; viewedByMeTime?: string | null };
export const FOLDER_MIME: string;
export function escapeDriveValue(value: string): string;
export function buildListParams(options: ListOptions): { q: string; orderBy: string | undefined };
export function mergeResults<T extends Sortable>(lists: T[][], options: ListOptions): T[];
export function fileComparator(options: ListOptions): (a: Sortable, b: Sortable) => number;
