import type { Prisma } from "@prisma/client";
import { notesSummary } from "@/lib/corp-memory/notes";

// Bộ nhớ công ty — đường GHI file ghi chú agent dùng chung: POST /memory/notes (agent.ts createAgentNote, file chính + file Lưu trữ) và
// script chạy bù scripts/backfill-archive-digest.ts. KHÔNG "server-only" / không tự mở DB — nhận client (transaction) từ nơi gọi, để
// script chạy bằng tsx dùng được. Mỗi lần nội dung đổi → cập nhật file + 1 bản lịch sử (memory_file_version).

export type MemoryWriteClient = Prisma.TransactionClient;

/** 1 bản lịch sử = nội dung SAU khi lưu (store.ts addVersion gọi hàm này). */
export async function createMemoryFileVersion(
  client: MemoryWriteClient,
  file: { id: string; name: string; contentMd: string },
  createdById: string | null,
  note: string | null,
): Promise<void> {
  await client.memoryFileVersion.create({ data: { fileId: file.id, name: file.name, contentMd: file.contentMd, createdById, note } });
}

export interface NoteFileRow {
  id: string;
  name: string;
  contentMd: string;
  folderId: string;
}

export interface RewriteNoteFileOptions {
  /** Người ghi (updatedById + người tạo bản lịch sử); null = hệ thống (script). */
  userId: string | null;
  /** Ghi chú bản lịch sử (≤ 300 ký tự — cắt bớt). */
  note: string;
  /** Tóm tắt file sau khi ghi; trả null = giữ tóm tắt cũ. Mặc định notesSummary (file ghi chú agent). */
  summarize?: (content: string) => string | null;
}

/**
 * Khoá hàng file (FOR UPDATE — 2 lượt ghi cùng file xếp hàng nhau, không mất mục), đọc nội dung hiện tại, `transform` → nội dung mới.
 * Giống hệt → không ghi, `changed: false`. Khác → cập nhật nội dung + tóm tắt + 1 bản lịch sử. Phải gọi TRONG transaction.
 */
export async function rewriteNoteFile<T>(
  tx: MemoryWriteClient,
  fileId: string,
  transform: (current: NoteFileRow) => { content: string; result: T },
  opts: RewriteNoteFileOptions,
): Promise<{ file: NoteFileRow; changed: boolean; result: T }> {
  await tx.$queryRaw`SELECT id FROM "memory_file" WHERE id = ${fileId} FOR UPDATE`;
  const current = await tx.memoryFile.findUniqueOrThrow({ where: { id: fileId }, select: { id: true, name: true, contentMd: true, folderId: true } });
  const { content, result } = transform(current);
  if (content === current.contentMd) return { file: current, changed: false, result };
  const summary = (opts.summarize ?? notesSummary)(content);
  const saved = await tx.memoryFile.update({
    where: { id: current.id },
    data: { contentMd: content, ...(summary === null ? {} : { summary }), updatedById: opts.userId },
    select: { id: true, name: true, contentMd: true, folderId: true },
  });
  await createMemoryFileVersion(tx, saved, opts.userId, opts.note.slice(0, 300));
  return { file: saved, changed: true, result };
}
