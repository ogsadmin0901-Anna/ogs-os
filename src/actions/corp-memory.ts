"use server";

import { z } from "zod";
import { db } from "@/lib/db";
import { requireAuth, type AuthSession } from "@/lib/require-auth";
import { ActionError } from "@/lib/action-error";
import { currentAgentUserId } from "@/lib/agent/context";
import { parseInput } from "@/lib/validations/goal";
import {
  autoSummary,
  buildMemoryTree,
  canDeleteFolder,
  canRenameFolder,
  flattenTree,
  folderPathNames,
  isReadOnlySource,
  MEMORY_LIMITS,
  memoryFilePath,
  normalizeFileName,
  normalizeFolderName,
  searchSnippet,
  type MemoryFolderRow,
  type MemoryTreeNode,
} from "@/lib/corp-memory/model";
import { notesSummary } from "@/lib/corp-memory/notes";
import { projectMemorySubtree, subtreeFolderIds } from "@/lib/corp-memory/project-scope";
import { addVersion, ensureMemoryFolders, hiddenFoldersFor } from "@/lib/corp-memory/store";
import { syncProjectMemory } from "@/lib/corp-memory/import";
import type { MemoryFileDetail, MemoryFileListItem, MemorySearchHit, MemoryVersionDetail, MemoryVersionItem } from "@/lib/corp-memory/types";

// Bộ nhớ công ty — trang Users → Agent AI → Bộ nhớ (spec docs/superpowers/specs/2026-11-18-corp-memory-design.md).
// Quyền: mọi người đăng nhập xem / thêm / sửa / xoá (có lịch sử); bot không dùng được các action này. Thư mục dự án / thư mục space ("Theo
// space/<KEY> <tên>") thuộc space người xem không đọc được → ẩn cả cây con; thư mục cũ "Chưa gắn dự án" / "Họp" của công ty chỉ ADMIN
// (luật: lib/corp-memory/visibility.ts — như mọi chỗ khác: không phải thành viên thì không thấy, docs/AUTHZ.md). Mọi action đọc / ghi
// (cây, file trong thư mục, xem / tải file, tìm, lịch sử, sửa, xoá…) đi qua loadView → chỉ thư mục người xem thấy. File tự nạp (Họp / Check-in /
// Bài học / File plan) chỉ đọc: lần nạp sau dựng lại từ nguồn; muốn ghi thêm thì tạo file riêng cùng thư mục.

const BOT_DENIED = "Bot không sửa bộ nhớ trên giao diện";
const FOLDER_NOT_FOUND = "Thư mục không tồn tại hoặc bạn không xem được";
const FILE_NOT_FOUND = "File không tồn tại hoặc bạn không xem được";
const READ_ONLY = "File này tự nạp từ dữ liệu gốc nên không sửa được — tạo file riêng trong thư mục để ghi thêm";

const idSchema = z.string().trim().min(1).max(40);
const contentSchema = z.string().max(MEMORY_LIMITS.content, `Nội dung tối đa ${MEMORY_LIMITS.content.toLocaleString("vi-VN")} ký tự`);
const summarySchema = z.string().max(MEMORY_LIMITS.summary, `Tóm tắt tối đa ${MEMORY_LIMITS.summary} ký tự`);
const noteSchema = z.string().max(MEMORY_LIMITS.note, `Ghi chú tối đa ${MEMORY_LIMITS.note} ký tự`);

async function requireHuman(): Promise<AuthSession> {
  const session = await requireAuth();
  if (session.user.role === "SYSTEM" || currentAgentUserId()) throw new ActionError(BOT_DENIED);
  return session;
}

interface View {
  tree: MemoryTreeNode[];
  visible: ReadonlySet<string>;
  byId: ReadonlyMap<string, MemoryFolderRow>;
}

/** Thư mục (đã tự tạo phần còn thiếu) + cây người xem thấy. */
async function loadView(session: AuthSession): Promise<View> {
  const folders = await ensureMemoryFolders();
  const [hidden, counts] = await Promise.all([
    hiddenFoldersFor(session, folders),
    db.memoryFile.groupBy({ by: ["folderId"], _count: { _all: true } }),
  ]);
  const tree = buildMemoryTree(folders, new Map(counts.map((c) => [c.folderId, c._count._all])), { hiddenFolderIds: hidden });
  return { tree, visible: new Set(flattenTree(tree).map((n) => n.id)), byId: new Map(folders.map((f) => [f.id, f])) };
}

function visibleFolder(view: View, id: string): MemoryFolderRow {
  const folder = view.byId.get(id);
  if (!folder || !view.visible.has(id)) throw new ActionError(FOLDER_NOT_FOUND);
  return folder;
}

const FILE_LIST_SELECT = { id: true, folderId: true, name: true, summary: true, source: true, updatedAt: true, updatedById: true } as const;
type FileRow = { id: string; folderId: string; name: string; summary: string; source: string; updatedAt: Date; updatedById: string | null };

async function userNames(ids: readonly (string | null)[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter((id): id is string => !!id))];
  if (unique.length === 0) return new Map();
  const users = await db.user.findMany({ where: { id: { in: unique } }, select: { id: true, name: true } });
  return new Map(users.map((u) => [u.id, u.name ?? "Không rõ"]));
}

function toListItem(row: FileRow, names: ReadonlyMap<string, string>): MemoryFileListItem {
  return {
    id: row.id,
    folderId: row.folderId,
    name: row.name,
    summary: row.summary,
    source: row.source,
    readOnly: isReadOnlySource(row.source),
    updatedAt: row.updatedAt.toISOString(),
    updatedByName: row.updatedById ? (names.get(row.updatedById) ?? "Không rõ") : null,
  };
}

async function loadVisibleFile(view: View, id: string) {
  const file = await db.memoryFile.findUnique({ where: { id: parseInput(idSchema, id) }, select: { ...FILE_LIST_SELECT, contentMd: true, createdAt: true } });
  if (!file || !view.visible.has(file.folderId)) throw new ActionError(FILE_NOT_FOUND);
  return file;
}

const summaryFor = (source: string, content: string, summary: string | undefined): string => {
  const typed = summary?.replace(/\s+/g, " ").trim();
  if (typed) return typed;
  return source === "agent" ? notesSummary(content) || autoSummary(content) : autoSummary(content);
};

async function assertFileNameFree(folderId: string, name: string, exceptId?: string): Promise<void> {
  const dup = await db.memoryFile.findFirst({
    where: { folderId, name: { equals: name, mode: "insensitive" }, ...(exceptId ? { id: { not: exceptId } } : {}) },
    select: { id: true },
  });
  if (dup) throw new ActionError(`Thư mục này đã có file "${name}" — đặt tên khác`);
}

async function assertFolderNameFree(parentId: string, name: string, exceptId?: string): Promise<void> {
  const dup = await db.memoryFolder.findFirst({
    where: { parentId, name: { equals: name, mode: "insensitive" }, ...(exceptId ? { id: { not: exceptId } } : {}) },
    select: { id: true },
  });
  if (dup) throw new ActionError(`Đã có thư mục "${name}" ở đây — đặt tên khác`);
}

// ---------- Đọc ----------

export async function getMemoryTree(): Promise<MemoryTreeNode[]> {
  const session = await requireHuman();
  return (await loadView(session)).tree;
}

/**
 * Tab "Bộ nhớ" của trang dự án: thư mục của dự án + thư mục con (cùng luật xem với cây đầy đủ). Không thấy thư mục dự án (không đọc được
 * space / dự án không có) → null.
 */
export async function getProjectMemoryTree(projectId: string): Promise<MemoryTreeNode | null> {
  const session = await requireHuman();
  return projectMemorySubtree((await loadView(session)).tree, parseInput(idSchema, projectId));
}

/** File trong 1 thư mục, mới sửa trước. */
export async function listMemoryFolderFiles(folderId: string): Promise<MemoryFileListItem[]> {
  const session = await requireHuman();
  const view = await loadView(session);
  const folder = visibleFolder(view, parseInput(idSchema, folderId));
  const rows = await db.memoryFile.findMany({ where: { folderId: folder.id }, orderBy: [{ updatedAt: "desc" }, { name: "asc" }], select: FILE_LIST_SELECT });
  const names = await userNames(rows.map((r) => r.updatedById));
  return rows.map((r) => toListItem(r, names));
}

export async function getMemoryFile(id: string): Promise<MemoryFileDetail> {
  const session = await requireHuman();
  const view = await loadView(session);
  const file = await loadVisibleFile(view, id);
  const names = await userNames([file.updatedById]);
  return {
    ...toListItem(file, names),
    path: memoryFilePath(folderPathNames(view.byId, file.folderId), file.name),
    contentMd: file.contentMd,
    createdAt: file.createdAt.toISOString(),
  };
}

/**
 * Tìm theo tên + nội dung (không phân biệt hoa thường), trong các thư mục người xem thấy, ≤ 50 file mới sửa trước. `withinFolderId` →
 * chỉ trong thư mục đó + thư mục con (tab Bộ nhớ của dự án).
 */
export async function searchMemoryFiles(query: string, withinFolderId?: string): Promise<MemorySearchHit[]> {
  const session = await requireHuman();
  const q = parseInput(z.string().trim().min(2, "Nhập ít nhất 2 ký tự để tìm").max(100), query);
  const view = await loadView(session);
  let folderIds: string[] = [...view.visible];
  if (withinFolderId !== undefined) {
    const within = visibleFolder(view, parseInput(idSchema, withinFolderId));
    const node = flattenTree(view.tree).find((n) => n.id === within.id);
    folderIds = node ? subtreeFolderIds(node) : [within.id];
  }
  const rows = await db.memoryFile.findMany({
    where: {
      folderId: { in: folderIds },
      OR: [{ name: { contains: q, mode: "insensitive" } }, { contentMd: { contains: q, mode: "insensitive" } }, { summary: { contains: q, mode: "insensitive" } }],
    },
    orderBy: { updatedAt: "desc" },
    take: MEMORY_LIMITS.searchResults,
    select: { ...FILE_LIST_SELECT, contentMd: true },
  });
  const names = await userNames(rows.map((r) => r.updatedById));
  return rows.map((r) => ({
    ...toListItem(r, names),
    path: memoryFilePath(folderPathNames(view.byId, r.folderId), r.name),
    snippet: searchSnippet(r.contentMd, q),
  }));
}

export async function listMemoryFileVersions(fileId: string): Promise<MemoryVersionItem[]> {
  const session = await requireHuman();
  const file = await loadVisibleFile(await loadView(session), fileId);
  const rows = await db.memoryFileVersion.findMany({
    where: { fileId: file.id },
    orderBy: { createdAt: "desc" },
    take: 100,
    select: { id: true, name: true, note: true, createdAt: true, createdById: true },
  });
  const names = await userNames(rows.map((r) => r.createdById));
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    note: r.note,
    createdAt: r.createdAt.toISOString(),
    createdByName: r.createdById ? (names.get(r.createdById) ?? "Không rõ") : null,
  }));
}

async function loadVisibleVersion(session: AuthSession, versionId: string) {
  const version = await db.memoryFileVersion.findUnique({
    where: { id: parseInput(idSchema, versionId) },
    select: { id: true, fileId: true, name: true, note: true, contentMd: true, createdAt: true, createdById: true },
  });
  if (!version) throw new ActionError("Bản lịch sử không còn");
  const view = await loadView(session);
  const file = await loadVisibleFile(view, version.fileId);
  return { version, file };
}

export async function getMemoryFileVersion(versionId: string): Promise<MemoryVersionDetail> {
  const session = await requireHuman();
  const { version } = await loadVisibleVersion(session, versionId);
  const names = await userNames([version.createdById]);
  return {
    id: version.id,
    name: version.name,
    note: version.note,
    contentMd: version.contentMd,
    createdAt: version.createdAt.toISOString(),
    createdByName: version.createdById ? (names.get(version.createdById) ?? "Không rõ") : null,
  };
}

// ---------- Thư mục ----------

export async function createMemoryFolder(input: { parentId: string; name: string }): Promise<{ id: string }> {
  const session = await requireHuman();
  const data = parseInput(z.strictObject({ parentId: idSchema, name: z.string() }), input);
  const parent = visibleFolder(await loadView(session), data.parentId);
  const name = normalizeFolderName(data.name);
  if (!name) throw new ActionError("Nhập tên thư mục");
  await assertFolderNameFree(parent.id, name);
  const max = await db.memoryFolder.aggregate({ where: { parentId: parent.id }, _max: { sortOrder: true } });
  return db.memoryFolder.create({
    data: { parentId: parent.id, name, kind: "custom", sortOrder: (max._max.sortOrder ?? 0) + 1, createdById: session.user.id },
    select: { id: true },
  });
}

export async function renameMemoryFolder(input: { id: string; name: string }): Promise<void> {
  const session = await requireHuman();
  const data = parseInput(z.strictObject({ id: idSchema, name: z.string() }), input);
  const folder = visibleFolder(await loadView(session), data.id);
  if (!canRenameFolder(folder)) throw new ActionError("Thư mục này tên theo sản phẩm / dự án (hoặc là thư mục hệ thống) — không đổi tên được");
  const name = normalizeFolderName(data.name);
  if (!name) throw new ActionError("Nhập tên thư mục");
  if (folder.parentId) await assertFolderNameFree(folder.parentId, name, folder.id);
  await db.memoryFolder.update({ where: { id: folder.id }, data: { name } });
}

/** Xoá thư mục tự tạo kèm mọi thư mục con + file bên trong. Thư mục sản phẩm / dự án / hệ thống không xoá được. */
export async function deleteMemoryFolder(input: { id: string }): Promise<void> {
  const session = await requireHuman();
  const { id } = parseInput(z.strictObject({ id: idSchema }), input);
  const view = await loadView(session);
  const folder = visibleFolder(view, id);
  if (!canDeleteFolder(folder)) throw new ActionError("Thư mục sản phẩm / dự án / hệ thống không xoá được");
  const node = flattenTree(view.tree).find((n) => n.id === folder.id);
  const linked = node ? flattenTree(node.children).some((n) => !n.canDelete) : false;
  if (linked) throw new ActionError("Trong thư mục có thư mục sản phẩm / dự án / hệ thống — không xoá được");
  await db.memoryFolder.delete({ where: { id: folder.id } });
}

/** Thư mục dự án: dựng lại Check-in.md / Bài học.md / File plan.md. */
export async function resyncProjectFolder(input: { folderId: string }): Promise<void> {
  const session = await requireHuman();
  const { folderId } = parseInput(z.strictObject({ folderId: idSchema }), input);
  const view = await loadView(session);
  const folder = visibleFolder(view, folderId);
  if (folder.kind !== "project" || !folder.projectId) throw new ActionError("Chỉ đồng bộ lại được thư mục dự án");
  try {
    await syncProjectMemory(folder.projectId);
  } catch (err) {
    console.error("[corp-memory] đồng bộ lại thư mục dự án lỗi", err);
    throw new ActionError("Không đồng bộ được — thử lại sau ít phút");
  }
}

// ---------- File ----------

const createFileSchema = z.strictObject({
  folderId: idSchema,
  name: z.string(),
  contentMd: contentSchema,
  summary: summarySchema.optional(),
  note: noteSchema.optional(),
  source: z.enum(["manual", "upload"]).optional(),
});

export async function createMemoryFile(input: z.input<typeof createFileSchema>): Promise<{ id: string }> {
  const session = await requireHuman();
  const data = parseInput(createFileSchema, input);
  const folder = visibleFolder(await loadView(session), data.folderId);
  const name = normalizeFileName(data.name);
  if (!name) throw new ActionError("Nhập tên file");
  await assertFileNameFree(folder.id, name);
  const source = data.source ?? "manual";
  const contentMd = data.contentMd.replace(/\r\n?/g, "\n");
  return db.$transaction(async (tx) => {
    const file = await tx.memoryFile.create({
      data: {
        folderId: folder.id,
        name,
        contentMd,
        summary: summaryFor(source, contentMd, data.summary),
        source,
        createdById: session.user.id,
        updatedById: session.user.id,
      },
      select: { id: true, name: true, contentMd: true },
    });
    await addVersion(tx, file, session.user.id, data.note?.trim() || (source === "upload" ? "Tải file lên" : "Tạo file"));
    return { id: file.id };
  });
}

const updateFileSchema = z.strictObject({
  id: idSchema,
  name: z.string().optional(),
  contentMd: contentSchema.optional(),
  summary: summarySchema.optional(),
  note: noteSchema.optional(),
  /** updatedAt lúc mở soạn — người khác lưu sau đó → báo, không ghi đè. */
  expectedUpdatedAt: z.string().optional(),
});

/** Sửa tên / nội dung / tóm tắt (file người viết, tải lên, agent ghi). Mỗi lần lưu 1 bản lịch sử. */
export async function updateMemoryFile(input: z.input<typeof updateFileSchema>): Promise<void> {
  const session = await requireHuman();
  const data = parseInput(updateFileSchema, input);
  const file = await loadVisibleFile(await loadView(session), data.id);
  if (isReadOnlySource(file.source)) throw new ActionError(READ_ONLY);
  if (data.expectedUpdatedAt && new Date(data.expectedUpdatedAt).getTime() !== file.updatedAt.getTime()) {
    throw new ActionError("File vừa được người khác sửa — đóng rồi mở lại để xem bản mới trước khi sửa");
  }
  const name = data.name === undefined ? file.name : normalizeFileName(data.name);
  if (!name) throw new ActionError("Nhập tên file");
  if (name !== file.name) await assertFileNameFree(file.folderId, name, file.id);
  const contentMd = data.contentMd === undefined ? file.contentMd : data.contentMd.replace(/\r\n?/g, "\n");
  const summary = data.summary === undefined && data.contentMd === undefined ? file.summary : summaryFor(file.source, contentMd, data.summary);
  if (name === file.name && contentMd === file.contentMd && summary === file.summary) return;
  await db.$transaction(async (tx) => {
    const saved = await tx.memoryFile.update({
      where: { id: file.id },
      data: { name, contentMd, summary, updatedById: session.user.id },
      select: { id: true, name: true, contentMd: true },
    });
    await addVersion(tx, saved, session.user.id, data.note?.trim() || (contentMd === file.contentMd ? "Đổi tên" : null));
  });
}

export async function deleteMemoryFile(input: { id: string }): Promise<void> {
  const session = await requireHuman();
  const { id } = parseInput(z.strictObject({ id: idSchema }), input);
  const file = await loadVisibleFile(await loadView(session), id);
  await db.memoryFile.delete({ where: { id: file.id } });
}

/** Khôi phục: lưu nội dung + tên của bản cũ thành bản mới (lịch sử giữ đủ). */
export async function restoreMemoryFileVersion(input: { versionId: string }): Promise<void> {
  const session = await requireHuman();
  const { versionId } = parseInput(z.strictObject({ versionId: idSchema }), input);
  const { version, file } = await loadVisibleVersion(session, versionId);
  if (isReadOnlySource(file.source)) throw new ActionError(READ_ONLY);
  const name = version.name !== file.name ? version.name : file.name;
  if (name !== file.name) await assertFileNameFree(file.folderId, name, file.id);
  const at = new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", dateStyle: "short", timeStyle: "short" }).format(version.createdAt);
  await db.$transaction(async (tx) => {
    const saved = await tx.memoryFile.update({
      where: { id: file.id },
      data: { name, contentMd: version.contentMd, summary: summaryFor(file.source, version.contentMd, undefined), updatedById: session.user.id },
      select: { id: true, name: true, contentMd: true },
    });
    await addVersion(tx, saved, session.user.id, `Khôi phục bản ${at}`);
  });
}
