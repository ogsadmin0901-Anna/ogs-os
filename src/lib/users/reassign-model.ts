// Hàng chờ phân công lại (OGS-168) — THUẦN, test ở reassign-model.test.ts. Ghi / đọc DB ở src/lib/users/reassign-server.ts.
//  - Khóa 1 tài khoản → mỗi việc (WorkItem) và việc con (Subtask) người đó đang làm, chưa Xong / Huỷ, thành 1 mục Chờ.
//  - Việc vẫn giữ người làm cũ tới khi CEO / People / Admin chọn người nhận (không tự gán). Chọn xong → đổi người làm, mục Đã phân công.
//  - Không trùng (người bị khóa, việc) khi đang Chờ: khóa lại / mở khóa rồi khóa lại không tạo thêm mục.
//  - Không có việc mở → không tạo mục nào. Mở khóa không đụng hàng chờ (mục Chờ giữ nguyên để quản lý xử lý).

export type ReassignTaskKind = "WORK_ITEM" | "SUBTASK";

export interface ReassignTaskRef {
  kind: ReassignTaskKind;
  id: string;
}

/** Trạng thái việc / việc con coi là "đang mở" (chưa Xong / Huỷ). */
export const isOpenTaskStatus = (status: string): boolean => status !== "DONE" && status !== "CANCELLED";

const keyOf = (ref: ReassignTaskRef) => `${ref.kind}:${ref.id}`;

/** Mục hàng chờ (cột DB) của 1 việc. */
export function queueRow(userId: string, ref: ReassignTaskRef): { userId: string; workItemId: string | null; subtaskId: string | null } {
  return { userId, workItemId: ref.kind === "WORK_ITEM" ? ref.id : null, subtaskId: ref.kind === "SUBTASK" ? ref.id : null };
}

/** Việc của 1 mục hàng chờ (đúng 1 trong 2 cột có giá trị). */
export function taskRefOf(row: { workItemId: string | null; subtaskId: string | null }): ReassignTaskRef | null {
  if (row.workItemId && !row.subtaskId) return { kind: "WORK_ITEM", id: row.workItemId };
  if (row.subtaskId && !row.workItemId) return { kind: "SUBTASK", id: row.subtaskId };
  return null;
}

/**
 * Mục cần tạo khi khóa `userId`: mỗi việc đang mở 1 mục, bỏ việc đã có mục Chờ của chính người này (khóa lại không trùng) và việc
 * lặp trong danh sách. Rỗng = không tạo gì.
 */
export function newQueueRows(
  userId: string,
  openTasks: readonly ReassignTaskRef[],
  pendingRows: readonly { workItemId: string | null; subtaskId: string | null }[],
): { userId: string; workItemId: string | null; subtaskId: string | null }[] {
  const seen = new Set(pendingRows.map(taskRefOf).filter((r): r is ReassignTaskRef => r !== null).map(keyOf));
  const rows: { userId: string; workItemId: string | null; subtaskId: string | null }[] = [];
  for (const ref of openTasks) {
    const key = keyOf(ref);
    if (seen.has(key)) continue;
    seen.add(key);
    rows.push(queueRow(userId, ref));
  }
  return rows;
}

export interface ReceiverCandidate {
  accountStatus: string;
  role: string;
  /** Là thành viên space của việc (hoặc Admin hệ thống — xem được mọi space). */
  inSpace: boolean;
}

/** Người nhận hợp lệ: tài khoản Đang hoạt động, người thật (không phải bot), vào được space của việc. */
export function canReceive(c: ReceiverCandidate): boolean {
  return c.accountStatus === "ACTIVE" && c.role !== "SYSTEM" && c.inSpace;
}

/**
 * Mục Chờ đã lỗi thời: trong lúc chờ, việc đã được đổi người làm bằng tay (không còn là người bị khóa) hoặc đã Xong / Huỷ. Giao từ
 * hàng chờ lúc này sẽ đè lên người mới → không giao, chỉ đóng mục.
 */
export function isStaleQueueTask(task: { oldUserId: string; assigneeId: string | null; status: string }): boolean {
  return task.assigneeId !== task.oldUserId || !isOpenTaskStatus(task.status);
}

/** Người nhận chọn được của 1 space: thành viên space + Admin hệ thống (vào được mọi space — server nhận như nhau), bỏ trùng, theo tên. */
export function mergeReceivers<T extends { id: string; name: string }>(members: readonly T[], admins: readonly T[]): T[] {
  const byId = new Map<string, T>();
  for (const p of [...members, ...admins]) if (!byId.has(p.id)) byId.set(p.id, p);
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name, "vi"));
}

// Câu lỗi (tiếng Việt) — có bản dịch ở src/i18n/server-error-sources.ts + messages serverErrors.
export const REASSIGN_MSG = {
  notFound: "Mục hàng chờ không còn — tải lại trang",
  alreadyDone: "Mục này đã được phân công — tải lại trang",
  badReceiver: "Người nhận phải là tài khoản Đang hoạt động và là thành viên không gian của việc",
  sameAsOld: "Chọn người nhận khác người đã bị khóa",
  taskTaken: "Việc đã có người nhận hoặc đã đóng — đã gỡ khỏi hàng chờ",
} as const;
