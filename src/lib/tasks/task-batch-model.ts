// OGS-370 — Giao đồng loạt (Create Studio V3 · US4): luật THUẦN của đợt giao. Nhập 1 lần → N việc cùng 1 đợt (task_batch), mỗi người nhận
// là PIC việc của mình, Done độc lập. Tiến độ đợt = số việc Xong / tổng số việc của đợt (không có trạng thái riêng cho đợt).
// Ghi: src/lib/tasks/task-batch-core.ts · lưu từ form: src/actions/task-studio.ts · xem tiến độ: src/actions/task-batch.ts. Test: task-batch-model.test.ts.

/** Tối đa người nhận mỗi đợt (spec G4) — tránh tạo quá nhiều việc một lúc. */
export const BULK_ASSIGN_MAX = 50;

// i18n-ignore — câu gốc server ném (bảng dịch: src/i18n/server-error-sources.ts)
export const TASK_BATCH_MSG = {
  tooMany: `Giao đồng loạt tối đa ${BULK_ASSIGN_MAX} người mỗi lần`,
  noAssignee: "Chọn ít nhất 1 người nhận",
  privateNotAllowed: "Việc Riêng tư không giao đồng loạt được",
  /** `{list}` = "Tên (lý do); Tên (lý do)". */
  blockedPrefix: "Chưa tạo việc nào — không giao được cho: ",
} as const;

/** Người nhận đợt giao: bỏ trống / trùng, giữ thứ tự chọn. */
export function batchAssigneeIds(ids: readonly (string | null | undefined)[]): string[] {
  return [...new Set(ids.filter((id): id is string => !!id))];
}

export interface BatchBlocked {
  name: string;
  reason: string;
}

/**
 * Câu báo khi có người không đủ quyền (cả đợt dừng, không tạo dở dang): mọi người cùng 1 lý do và là cả đợt → lý do đó (lỗi chung của form,
 * vd thiếu Không gian); còn lại → "Chưa tạo task nào — không giao được cho: A (lý do); B (lý do)".
 */
export function batchBlockedMessage(blocked: readonly BatchBlocked[], total: number): string {
  if (blocked.length === 0) return "";
  const reasons = new Set(blocked.map((b) => b.reason));
  if (blocked.length === total && reasons.size === 1 && total > 1) return blocked[0].reason;
  const list = blocked.map((b) => `${b.name} (${b.reason})`).join("; ");
  return `${TASK_BATCH_MSG.blockedPrefix}${list}`;
}

export interface BatchProgressItem {
  status: string;
}

/** Tiến độ đợt: số việc Xong / tổng số việc còn trong đợt. */
export function batchProgress(items: readonly BatchProgressItem[]): { done: number; total: number } {
  return { done: items.filter((i) => i.status === "DONE").length, total: items.length };
}
