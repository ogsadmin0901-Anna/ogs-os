import type { WorkStatus } from "@/lib/work-item-status";

// Điều kiện của trạng thái ĐÍCH (OGS-35, spec mục 5) — không ép thứ tự chuyển, chỉ kiểm trạng thái sẽ tới:
//   Đang làm / Chờ duyệt / Xong → bắt buộc có PIC (người được giao).
//   Xong + loại việc bật "Bắt buộc minh chứng" → phải có link kết quả hoặc file đính kèm.
//   Bị chặn → bắt buộc lý do.
// Cần làm (Backlog cho phép chưa giao) và Hủy không có điều kiện.

export const STATUS_GATE_MSG = {
  needAssignee: "Cần chọn người được giao (PIC) trước khi chuyển sang “Đang làm”, “Chờ duyệt” hoặc “Xong”",
  needBlockedReason: "Nhập lý do bị chặn trước khi chuyển sang “Bị chặn”",
  needEvidence: "Loại việc này bắt buộc minh chứng: thêm link kết quả hoặc đính kèm file trước khi chuyển sang “Xong”",
} as const;

export const BLOCKED_REASON_MAX = 2000;

const NEEDS_ASSIGNEE: ReadonlySet<WorkStatus> = new Set<WorkStatus>(["IN_PROGRESS", "IN_REVIEW", "DONE"]);

export type StatusGateInput = {
  /** Trạng thái sau khi lưu. */
  status: WorkStatus;
  /** PIC sau khi lưu. */
  assigneeId: string | null | undefined;
  /** Lý do bị chặn sau khi lưu. */
  blockedReason: string | null | undefined;
  /** Loại việc (sau khi lưu) bật "Bắt buộc minh chứng". */
  requireEvidence: boolean;
  /** Có link kết quả hoặc file đính kèm. */
  hasEvidence: boolean;
  /** Trạng thái đổi trong lần lưu này. Minh chứng chỉ kiểm lúc CHUYỂN sang Xong (sửa việc đã Xong không bị chặn). */
  statusChanged: boolean;
};

/** Lỗi đầu tiên của trạng thái đích (tiếng Việt) — null = hợp lệ. */
export function statusGateError(input: StatusGateInput): string | null {
  if (NEEDS_ASSIGNEE.has(input.status) && !input.assigneeId) return STATUS_GATE_MSG.needAssignee;
  if (input.status === "BLOCKED" && !input.blockedReason?.trim()) return STATUS_GATE_MSG.needBlockedReason;
  if (input.statusChanged && input.status === "DONE" && input.requireEvidence && !input.hasEvidence) return STATUS_GATE_MSG.needEvidence;
  return null;
}

/** Trạng thái đích có cần kiểm minh chứng không (tránh đọc file đính kèm khi không cần). */
export function needsEvidenceCheck(status: WorkStatus, requireEvidence: boolean): boolean {
  return status === "DONE" && requireEvidence;
}

/** Có minh chứng: ít nhất 1 link kết quả hoặc 1 file đính kèm. */
export function hasEvidence(resultLinks: readonly string[] | null | undefined, attachmentCount: number): boolean {
  return (resultLinks?.some((link) => link.trim().length > 0) ?? false) || attachmentCount > 0;
}

/**
 * Lý do bị chặn sau bản sửa: rời Bị chặn → xoá lý do (không để lý do cũ treo); ở Bị chặn → lý do gửi kèm (trim, rỗng = null) hoặc giữ
 * lý do cũ. undefined = không đổi cột.
 */
export function nextBlockedReason(input: {
  nextStatus: WorkStatus;
  patchReason: string | null | undefined;
  currentReason: string | null;
}): string | null | undefined {
  if (input.nextStatus !== "BLOCKED") return input.currentReason === null ? undefined : null;
  if (input.patchReason === undefined) return undefined;
  return input.patchReason?.trim() || null;
}

/** Bản sửa có đụng tới điều kiện trạng thái không (đổi trạng thái, đổi / gỡ PIC, sửa lý do) — không thì khỏi kiểm. */
export function patchTouchesStatusGate(patch: { status?: unknown; assigneeId?: unknown; blockedReason?: unknown }): boolean {
  return patch.status !== undefined || patch.assigneeId !== undefined || patch.blockedReason !== undefined;
}
