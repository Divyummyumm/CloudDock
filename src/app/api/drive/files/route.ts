import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { driveClientFor, driveFailure, listDriveFiles } from "@/lib/drive";
import { currentUser, userWithFeature, validRequestOrigin } from "@/lib/security";
import { rateLimited, userRateLimited } from "@/lib/rate-limit";
import { escapeDriveValue, FOLDER_MIME } from "@/lib/drive-query.mjs";
import { sanitizeFileName } from "@/lib/upload-core.mjs";

export const runtime = "nodejs";
const NO_STORE = { "Cache-Control": "private, no-store" };
const querySchema = z.object({ accountId: z.string().min(8).max(30).optional(), folderId: z.string().min(1).max(200).optional(), q: z.string().max(200).optional(), mimeType: z.string().max(255).optional(), owner: z.enum(["me", "others"]).optional(), pageSize: z.coerce.number().int().min(1).max(100).optional(), pageToken: z.string().max(8192).optional(), view: z.enum(["all_files", "recent", "starred", "shared_with_me", "trash"]).optional(), sort: z.enum(["modified", "modified_asc", "name", "name_desc", "size", "size_asc"]).optional() }).strict();
const createSchema = z.object({
  accountId: z.string().min(8).max(30),
  name: z.string().trim().min(1).max(255),
  parentId: z.string().min(1).max(200).regex(/^[A-Za-z0-9_-]+$/).optional(),
  // Folder uploads set this so dropping "Photos" twice merges into one "Photos" instead of making a copy.
  reuseExisting: z.boolean().optional(),
}).strict();

export async function GET(request: NextRequest) {
  if (rateLimited(request, "drive-files", 60)) return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  const parsed = querySchema.safeParse(Object.fromEntries(request.nextUrl.searchParams));
  if (!parsed.success) return NextResponse.json({ error: "Invalid query" }, { status: 400 });
  try {
    return NextResponse.json(await listDriveFiles(user.id, parsed.data), { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    const status = message === "ACCOUNT_NOT_FOUND" ? 404 : message === "INVALID_PAGE_TOKEN" ? 400 : 503;
    return NextResponse.json({ error: status === 503 ? "Unable to list Drive files" : status === 404 ? "Account not found" : "Invalid page token" }, { status, headers: { "Cache-Control": "no-store" } });
  }
}

/** Creates a folder. Needs a drive with upload & sharing turned on and the upload feature switched on for the user. */
export async function POST(request: NextRequest) {
  if (!validRequestOrigin(request)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (rateLimited(request, "drive-folder-create", 300)) return NextResponse.json({ error: "Too many requests. Wait a minute, then try again." }, { status: 429 });
  const { user, allowed } = await userWithFeature("upload");
  if (!user) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  if (!allowed) return NextResponse.json({ error: "An administrator turned off uploads for your account.", code: "feature_off" }, { status: 403 });
  if (userRateLimited(user.id, "drive-folder-create-user", 300)) return NextResponse.json({ error: "Too many requests. Wait a minute, then try again." }, { status: 429 });
  const body = createSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Invalid request" }, { status: 400, headers: NO_STORE });
  const input = body.data;
  try {
    const { drive } = await driveClientFor(input.accountId, user.id, { need: "full" });
    const name = sanitizeFileName(input.name, "New folder");
    const parent = input.parentId ?? "root";
    if (input.parentId) {
      const target = (await drive.files.get({ fileId: input.parentId, fields: "id,mimeType,trashed,capabilities(canAddChildren)", supportsAllDrives: true })).data;
      if (target.mimeType !== FOLDER_MIME || target.trashed || target.capabilities?.canAddChildren === false) return NextResponse.json({ error: "You can’t create a folder there.", code: "destination_invalid" }, { status: 400, headers: NO_STORE });
    }
    const fields = "id,name,mimeType,parents,webViewLink";
    if (input.reuseExisting) {
      const found = await drive.files.list({ q: `name = '${escapeDriveValue(name)}' and mimeType = '${FOLDER_MIME}' and '${escapeDriveValue(parent)}' in parents and trashed = false`, pageSize: 1, fields: `files(${fields})`, spaces: "drive", supportsAllDrives: true, includeItemsFromAllDrives: true });
      const existing = found.data.files?.[0];
      if (existing) return NextResponse.json({ file: existing, existing: true }, { headers: NO_STORE });
    }
    const created = await drive.files.create({ requestBody: { name, mimeType: FOLDER_MIME, parents: [parent] }, fields, supportsAllDrives: true });
    await audit(user.id, "folder.created", "drive_file", created.data.id ?? undefined, { accountId: input.accountId }).catch(() => undefined);
    return NextResponse.json({ file: created.data, existing: false }, { status: 201, headers: NO_STORE });
  } catch (error) {
    const failure = driveFailure(error);
    return NextResponse.json({ error: failure.message, code: failure.code }, { status: failure.status, headers: NO_STORE });
  }
}
