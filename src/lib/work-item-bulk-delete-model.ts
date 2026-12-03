// Luật thuần của "Xoá nhiều việc" ở Backlog / Timeline (EXC-1729): chia việc xoá được / bị bỏ qua + câu thông báo kết quả.
// Server (src/actions/work-item-delete.ts deleteWorkItemsBulk) gom sự kiện từ DB rồi gọi các hàm ở đây; client dùng để báo kết quả.

import { AI_LABEL_PREFIX, AI_STATES } from "@/lib/agent/pipeline";
import { BACKLOG_IDS_MAX } from "@/lib/backlog-limits";

/** Spec G5: dùng đúng mức của các thao tác hàng loạt đang có, không đặt số mới. */
export const BULK_DELETE_MAX = BACKLOG_IDS_MAX;

export const bulkDeleteLimitMessage = (max: number = BULK_DELETE_MAX) => `Mỗi lần xoá tối đa ${max} việc`;

/** Lý do 1 việc bị bỏ qua khi xoá hàng loạt. */
export type BulkDeleteSkipReason = "epic" | "no-permission" | "in-pipeline" | "not-found" | "failed";

export interface BulkDeleteSkip {
  id: string;
  reason: BulkDeleteSkipReason;
}

export interface BulkDeleteResult {
  deletedIds: string[];
  skipped: BulkDeleteSkip[];
}

/** Sự kiện của 1 việc (server đọc từ DB SAU khi lọc theo quyền xem). */
export interface BulkDeleteCandidate {
  id: string;
  isEpic: boolean;
  /** Người gọi là người tạo / được giao / phụ trách việc. */
  isOwn: boolean;
  /** Việc (hoặc việc con / subtask của nó) đang chạy trong dây chuyền AI. */
  inPipeline: boolean;
}

/** Quyền xoá của người gọi trong space chứa việc. */
export interface BulkDeletePermissions {
  /** "Xoá việc của người khác" (issue.delete) — admin / Owner cũng tính là có. */
  canDeleteAny: boolean;
  /** "Xoá việc của mình" (issue.delete_own). */
  canDeleteOwn: boolean;
}

/** Nhãn ai:* đang chạy (ai:xong = đã xong, không còn chạy). */
export function isActiveAiLabel(name: string): boolean {
  return name.startsWith(AI_LABEL_PREFIX) && name !== AI_STATES.DONE;
}

/** Subtask có dây chuyền riêng đang chạy (aiState khác rỗng và khác ai:xong). */
export function isActiveAiState(state: string | null | undefined): boolean {
  return !!state && state !== AI_STATES.DONE;
}

/**
 * Chia các việc đã chọn: theo đúng thứ tự `requestedIds` (bỏ trùng). Id không có trong `candidates` (đã bị xoá / không xem được)
 * → "not-found". Thứ tự xét: Epic (spec G2 — Epic chỉ xoá lẻ) → quyền xoá → dây chuyền AI (spec mục 8: bỏ qua, kể cả người duyệt code).
 * `permissionsOf` trả quyền theo việc (mỗi việc có thể thuộc space khác nhau).
 */
export function partitionBulkDelete(
  requestedIds: readonly string[],
  candidates: readonly BulkDeleteCandidate[],
  permissionsOf: (id: string) => BulkDeletePermissions,
): { deletable: string[]; skipped: BulkDeleteSkip[] } {
  const byId = new Map(candidates.map((c) => [c.id, c]));
  const deletable: string[] = [];
  const skipped: BulkDeleteSkip[] = [];
  for (const id of new Set(requestedIds)) {
    const item = byId.get(id);
    if (!item) { skipped.push({ id, reason: "not-found" }); continue; }
    if (item.isEpic) { skipped.push({ id, reason: "epic" }); continue; }
    const perms = permissionsOf(id);
    if (!perms.canDeleteAny && !(perms.canDeleteOwn && item.isOwn)) { skipped.push({ id, reason: "no-permission" }); continue; }
    if (item.inPipeline) { skipped.push({ id, reason: "in-pipeline" }); continue; }
    deletable.push(id);
  }
  return { deletable, skipped };
}

/** Cụm chữ đứng sau "N việc" trong thông báo (spec mục 7). */
export const SKIP_REASON_TEXT: Record<BulkDeleteSkipReason, string> = {
  "no-permission": "bạn không có quyền xoá",
  "in-pipeline": "đang chạy trong dây chuyền AI",
  epic: "là Epic (Epic phải xoá lẻ)",
  "not-found": "đã bị xoá trước đó",
  failed: "bị lỗi khi xoá, thử lại sau",
};

const REASON_ORDER: readonly BulkDeleteSkipReason[] = ["no-permission", "in-pipeline", "epic", "not-found", "failed"];

/** "2 việc bạn không có quyền xoá, 1 việc đang chạy trong dây chuyền AI" — gom theo lý do, thứ tự cố định. */
export function skipReasonSummary(skipped: readonly BulkDeleteSkip[]): string {
  const counts = new Map<BulkDeleteSkipReason, number>();
  for (const s of skipped) counts.set(s.reason, (counts.get(s.reason) ?? 0) + 1);
  return REASON_ORDER.filter((r) => counts.has(r))
    .map((r) => `${counts.get(r)} việc ${SKIP_REASON_TEXT[r]}`)
    .join(", ");
}

/** Thông báo kết quả: kind để client chọn kiểu toast (thành công / cảnh báo / lỗi). */
export function bulkDeleteMessage(result: BulkDeleteResult): { kind: "success" | "partial" | "none"; text: string } {
  const deleted = result.deletedIds.length;
  const skipped = result.skipped.length;
  if (skipped === 0) return { kind: "success", text: `Đã xoá ${deleted} việc` };
  const reasons = skipReasonSummary(result.skipped);
  if (deleted === 0) return { kind: "none", text: `Không xoá được việc nào: ${reasons}` };
  // 1 nhóm lý do: "bỏ qua 2 việc bạn không có quyền xoá" (AC3); nhiều nhóm: "bỏ qua 3 việc: 2 việc …, 1 việc …".
  const oneGroup = new Set(result.skipped.map((s) => s.reason)).size === 1;
  const tail = oneGroup ? `${skipped} việc ${SKIP_REASON_TEXT[result.skipped[0].reason]}` : `${skipped} việc: ${reasons}`;
  return { kind: "partial", text: `Đã xoá ${deleted} việc, bỏ qua ${tail}` };
}

/** Câu hỏi của hộp xác nhận (spec mục 7). */
export function bulkDeleteConfirmTitle(count: number): string {
  return `Xoá ${count} việc đã chọn?`;
}
export const BULK_DELETE_CONFIRM_DESCRIPTION = "Các việc con trong checklist sẽ bị xoá theo. Không hoàn tác được.";
