// OGS-374 — Xoá mềm / khôi phục Task, Project + trang "Đã xoá" (chỉ CEO V6.3). Luật THUẦN (test trash-model.test.ts).
//  - Mọi lần xoá Task / Project (của MỌI người có quyền xoá — ai được xoá giữ như cũ) = ghi deletedAt + deletedById, không xoá dòng; mã TASK /
//    PRJ, lịch sử, bình luận, file giữ nguyên. Lọc lúc đọc: src/lib/soft-delete-model.ts.
//  - Khôi phục + xem trang Đã xoá: chỉ CEO V6.3 người thật (agent / MCP / token kể cả của CEO bị từ chối — máy chủ kiểm ở mỗi action).
//  - Không có xoá vĩnh viễn, không có việc tự dọn.
//  - Mỗi lần xoá / khôi phục ghi 1 dòng audit_log (work_item.delete / work_item.restore / project.delete / project.restore) kèm mã, tên,
//    người làm.

// i18n-ignore — câu gốc trong code (dịch qua src/i18n/server-error-sources.ts)
export const TRASH_MSG = {
  ceoOnly: "Chỉ CEO V6.3 xem được mục Đã xoá và khôi phục",
  notDeleted: "Mục này không có trong danh sách Đã xoá",
  restoreParentFirst: "Khôi phục việc cha trước",
  alreadyDeleted: "Mục này không tồn tại hoặc đã bị xoá",
} as const;

export const TRASH_TABS = ["task", "project"] as const;
export type TrashTab = (typeof TRASH_TABS)[number];

/** ?tab= của trang Đã xoá → tab hợp lệ (mặc định Task). */
export function parseTrashTab(raw: unknown): TrashTab {
  return raw === "project" ? "project" : "task";
}

/** Đường dẫn trang Đã xoá (lối vào ở menu Cài đặt công ty — chỉ CEO thấy). */
export const TRASH_HREF = "/deleted";

export const trashTabHref = (tab: TrashTab): string => (tab === "task" ? TRASH_HREF : `${TRASH_HREF}?tab=${tab}`);

export type TrashAuditAction = "work_item.delete" | "work_item.restore" | "project.delete" | "project.restore";

/** 1 dòng audit_log của lần xoá / khôi phục: mã, tên, người làm (actorId). */
export function trashAuditEntry(input: {
  action: TrashAuditAction;
  actorId: string;
  actorName: string | null;
  id: string;
  code: string | null;
  title: string;
  spaceId: string | null;
}) {
  const isProject = input.action.startsWith("project.");
  const snapshot = { code: input.code, title: input.title, spaceId: input.spaceId, by: { id: input.actorId, name: input.actorName } };
  const deleting = input.action.endsWith(".delete");
  return {
    actorId: input.actorId,
    action: input.action,
    entityType: isProject ? "space_project" : "work_item",
    entityId: input.id,
    // Xoá: trước = đang dùng, sau = đã xoá. Khôi phục: ngược lại.
    before: { ...snapshot, deleted: !deleting },
    after: { ...snapshot, deleted: deleting },
  };
}

/**
 * Khôi phục 1 việc được không. Việc cha (không phải Epic) còn đang ở trạng thái đã xoá → chặn "Khôi phục việc cha trước". Story dưới Epic
 * đã xoá vẫn khôi phục được (Story vốn vẫn hiện khi Epic bị xoá — spec mục 9).
 */
export function restoreBlockReason(input: { deleted: boolean; parent: { deleted: boolean; isEpic: boolean } | null }): string | null {
  if (!input.deleted) return TRASH_MSG.notDeleted;
  if (input.parent?.deleted && !input.parent.isEpic) return TRASH_MSG.restoreParentFirst;
  return null;
}

/** Mã người dùng thấy + tên — dùng cho hộp xác nhận "Xoá <mã> <tên>?" (không có mã → chỉ tên trong ngoặc kép). */
export function codeAndName(code: string | null | undefined, name: string): string {
  return code ? `${code} ${name}` : `"${name}"`;
}
