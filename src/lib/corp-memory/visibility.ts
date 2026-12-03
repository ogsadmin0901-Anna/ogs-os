// Bộ nhớ công ty — AI THẤY THƯ MỤC NÀO + GHI VÀO ĐÂU. THUẦN, có test visibility.test.ts. Dùng chung cho giao diện (actions/corp-memory.ts:
// cây, file, tìm, lịch sử, tải về) và bot (lib/corp-memory/agent.ts: GET /memory/corp kể cả &path=, POST /memory/notes).
//
// Luật (theo docs/AUTHZ.md: không phải thành viên space thì không thấy gì của space đó):
//  - Thư mục dự án: chỉ ai đọc được space của dự án VÀ xem được dự án (Riêng tư — EXC-1788; dự án không còn / không rõ space → ẩn).
//  - Thư mục space ("Theo space/<KEY> <tên>"): chỉ ai đọc được space đó (space đã xoá → ẩn).
//  - Thư mục cũ "Chưa gắn dự án" / "Họp" của công ty (trước khi có "Theo space"): chỉ ADMIN hệ thống.
//  - Ẩn 1 thư mục = ẩn cả cây con. ADMIN hệ thống thấy hết.
//  - Còn lại (gốc, sản phẩm, thư mục tự tạo, "Theo space" rỗng): mọi người đăng nhập.
// Biên bản họp: dự án (nếu có) → thư mục space của cuộc họp → không có chỗ (không nạp) — KHÔNG về sản phẩm / công ty (routeMemoryTarget).
// Ghi chú agent (POST /memory/notes, kể cả "Tổng kết việc"): dự án → "<Sản phẩm của việc>/Theo space/<space của việc>" → thư mục space
// của việc → không có chỗ (409) (routeNoteTarget — owner 2026-11-21: việc không dự án mà có sản phẩm thì xếp dưới sản phẩm để tra theo sản
// phẩm). Thư mục space dưới sản phẩm theo đúng luật thư mục space (chỉ người đọc được space thấy) — KHÔNG BAO GIỜ ghi vào thư mục sản phẩm
// trần hay gốc công ty (ai đăng nhập cũng thấy → lộ dữ liệu space riêng).

import {
  CORP_MEETINGS_FOLDER_ID,
  isSpaceScopedFolderId,
  NO_PROJECT_FOLDER_ID,
  productSpaceFolderId,
  spaceFolderId,
  type MemoryFolderRow,
} from "@/lib/corp-memory/model";

/** Thư mục cũ dưới công ty — chỉ ADMIN hệ thống thấy. */
export const LEGACY_ADMIN_ONLY_FOLDER_IDS: ReadonlySet<string> = new Set([NO_PROJECT_FOLDER_ID, CORP_MEETINGS_FOLDER_ID]);

export interface MemoryAccess {
  /** ADMIN hệ thống — thấy mọi thư mục. */
  isAdmin: boolean;
  /** Space người xem đọc được ("ALL" = mọi space). */
  readableSpaceIds: "ALL" | ReadonlySet<string>;
  /** projectId → spaceId của các dự án còn tồn tại mà người xem XEM được (dự án Riêng tư không có tên → không có ở đây — EXC-1788). */
  projectSpaces: ReadonlyMap<string, string>;
  /**
   * Id thư mục chỉ 1 space thấy → spaceId: thư mục space (spaceFolderMap) + thư mục space dưới sản phẩm (productSpaceFolderMap) của mọi
   * space / sản phẩm còn tồn tại. Id không có ở đây (space / sản phẩm đã xoá, trùng băm) → chỉ ADMIN thấy.
   */
  spaceFolders: ReadonlyMap<string, string>;
}

export function spaceFolderMap(spaceIds: Iterable<string>): Map<string, string> {
  return new Map([...spaceIds].map((id) => [spaceFolderId(id), id]));
}

/** Id "<Sản phẩm>/Theo space/<space>" → spaceId cho mọi cặp sản phẩm × space. 2 cặp trùng id (gần như không thể) → bỏ id đó (ẩn). */
export function productSpaceFolderMap(productIds: Iterable<string>, spaceIds: Iterable<string>): Map<string, string> {
  const spaces = [...spaceIds];
  const out = new Map<string, string>();
  const clash = new Set<string>();
  for (const productId of productIds) {
    for (const spaceId of spaces) {
      const id = productSpaceFolderId(productId, spaceId);
      if (out.has(id) && out.get(id) !== spaceId) clash.add(id);
      out.set(id, spaceId);
    }
  }
  for (const id of clash) out.delete(id);
  return out;
}

const canRead = (access: MemoryAccess, spaceId: string | undefined): boolean =>
  spaceId !== undefined && (access.readableSpaceIds === "ALL" || access.readableSpaceIds.has(spaceId));

/** Thư mục người xem KHÔNG được thấy (gốc của cây con bị ẩn — buildMemoryTree / collectLevelFolders bỏ cả cây con). */
export function hiddenMemoryFolderIds(folders: readonly MemoryFolderRow[], access: MemoryAccess): Set<string> {
  if (access.isAdmin) return new Set();
  const hidden = new Set<string>();
  for (const f of folders) {
    if (LEGACY_ADMIN_ONLY_FOLDER_IDS.has(f.id)) hidden.add(f.id);
    // Thư mục dự án (kể cả dự án đã xoá → projectId trống): chỉ người đọc được space của dự án; mồ côi → chỉ admin.
    else if ((f.kind === "project" || f.projectId) && !canRead(access, f.projectId ? access.projectSpaces.get(f.projectId) : undefined)) hidden.add(f.id);
    else if (isSpaceScopedFolderId(f.id) && !canRead(access, access.spaceFolders.get(f.id))) hidden.add(f.id);
  }
  return hidden;
}

export type MemoryTarget = { level: "project"; id: string } | { level: "space"; id: string };

/** Ghi chú agent / biên bản họp vào đâu: dự án → space → null (không ghi). `projectId` phải là dự án người gọi đọc được. */
export function routeMemoryTarget(ctx: { projectId: string | null; spaceId: string | null }): MemoryTarget | null {
  if (ctx.projectId) return { level: "project", id: ctx.projectId };
  if (ctx.spaceId) return { level: "space", id: ctx.spaceId };
  return null;
}

export type NoteTarget = MemoryTarget | { level: "product-space"; productId: string; spaceId: string };

/**
 * Ghi chú agent vào đâu (owner 2026-11-21): dự án chứa việc → thư mục space của việc dưới sản phẩm của việc (sản phẩm của việc, không
 * có → của Epic cha / dự án chứa việc mà người gọi đọc được) → thư mục space của việc → null (không ghi). Sản phẩm mà việc không có space →
 * null (không có thư mục giới hạn được). `projectId` phải là dự án người gọi đọc được. Biên bản họp vẫn dùng routeMemoryTarget.
 */
export function routeNoteTarget(ctx: { projectId: string | null; productId: string | null; spaceId: string | null }): NoteTarget | null {
  if (ctx.projectId) return { level: "project", id: ctx.projectId };
  if (ctx.productId && ctx.spaceId) return { level: "product-space", productId: ctx.productId, spaceId: ctx.spaceId };
  if (ctx.spaceId) return { level: "space", id: ctx.spaceId };
  return null;
}
