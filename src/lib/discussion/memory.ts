import "server-only";
import { db } from "@/lib/db";
import type { AuthSession } from "@/lib/require-auth";
import { normalizeFileName } from "@/lib/corp-memory/model";
import { ensureChildFolder, ensureMemoryFolders, hiddenFoldersFor } from "@/lib/corp-memory/store";
import { createMemoryFile, getMemoryFile, updateMemoryFile } from "@/actions/corp-memory";
import {
  buildMemoryDoc,
  DISCUSSION_MEMORY_FOLDER,
  memoryFileName,
  replaceUsSection,
  usListSection,
  type MemoryDocInput,
  type MemoryStoryRow,
} from "@/lib/discussion/model";

// File tóm tắt phiên trong Bộ nhớ công ty (spec mục "Bộ nhớ"): "Trao đổi/<yyyy-mm-dd> <tên>.md" trong thư mục dự án (có dự án) hoặc thư
// mục sản phẩm. Nguồn manual (người sửa được), người tạo = người nói — ghi qua ĐÚNG server action của trang Bộ nhớ (createMemoryFile /
// updateMemoryFile: quyền thấy thư mục, lịch sử phiên bản). Khi quyết chỉ thay đoạn giữa 2 dấu mốc danh sách US (quyết định 6).
// Tất cả best-effort: lỗi chỉ ghi log, không làm hỏng phiên / quyết định (quyết định 5).

const NAME_TRIES = 20;

/** Thư mục cha: thư mục dự án → thư mục sản phẩm; null khi không có / người nói không thấy. */
async function parentFolderId(session: AuthSession, ref: { projectId: string | null; productId: string | null }): Promise<string | null> {
  const folders = await ensureMemoryFolders();
  const hidden = await hiddenFoldersFor(session, folders);
  const byProject = ref.projectId ? folders.find((f) => f.kind === "project" && f.projectId === ref.projectId) : undefined;
  const byProduct = ref.productId ? folders.find((f) => f.kind === "product" && f.productId === ref.productId) : undefined;
  const parent = [byProject, byProduct].find((f) => f && !hidden.has(f.id));
  return parent?.id ?? null;
}

async function freeFileName(folderId: string, createdAt: Date, title: string): Promise<string> {
  for (let copy = 1; copy <= NAME_TRIES; copy += 1) {
    const name = normalizeFileName(memoryFileName(createdAt, title, copy)) ?? `${copy}.md`;
    const dup = await db.memoryFile.findFirst({ where: { folderId, name: { equals: name, mode: "insensitive" } }, select: { id: true } });
    if (!dup) return name;
  }
  return normalizeFileName(memoryFileName(createdAt, `${title} ${Date.now()}`)) ?? `${Date.now()}.md`;
}

/** Tạo file tóm tắt + gắn vào phiên. Trả id file (null = không tạo được — đã ghi log). */
export async function createSummaryFile(
  session: AuthSession,
  sessionId: string,
  ref: { projectId: string | null; productId: string | null },
  doc: MemoryDocInput,
): Promise<string | null> {
  try {
    const parent = await parentFolderId(session, ref);
    if (!parent) return null;
    const folderId = await ensureChildFolder(db, parent, DISCUSSION_MEMORY_FOLDER);
    const name = await freeFileName(folderId, doc.createdAt, doc.title);
    const { id } = await createMemoryFile({ folderId, name, contentMd: buildMemoryDoc(doc), note: "Tạo từ trao đổi với Claude" });
    await db.discussionSession.update({ where: { id: sessionId }, data: { memoryFileId: id } });
    return id;
  } catch (err) {
    console.error("[discussion] không tạo được file tóm tắt", err);
    return null;
  }
}

/** Cập nhật đoạn danh sách US của file tóm tắt (sau khi quyết / sửa US). File đã xoá / người sửa không thấy → bỏ qua (ghi log). */
export async function refreshSummaryFile(fileId: string | null, stories: readonly MemoryStoryRow[]): Promise<void> {
  if (!fileId) return;
  try {
    const file = await getMemoryFile(fileId);
    const contentMd = replaceUsSection(file.contentMd, usListSection(stories));
    if (contentMd === file.contentMd) return;
    await updateMemoryFile({ id: file.id, contentMd, note: "Cập nhật danh sách US (trao đổi với Claude)", expectedUpdatedAt: file.updatedAt });
  } catch (err) {
    console.error("[discussion] không cập nhật được file tóm tắt", err);
  }
}
