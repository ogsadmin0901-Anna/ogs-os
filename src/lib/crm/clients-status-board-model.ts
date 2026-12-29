import { compareClientRows } from "@/lib/crm/clients-screen-model";
import { CLIENT_STATUS_MSG, cancelReasonProblem, cleanCancelReason, type ClientStatusValue } from "@/lib/crm/client-status-model";

// OGS-357 — Kanban của tab Danh sách (?tab=list&view=kanban), thay bảng "Trạng thái hồ sơ" cũ của OGS-292. Cột = trạng thái khách hệ thống
// (client-status-model.ts), lấy từ MỘT mảng cấu hình KANBAN_LANES — Anna chốt Q2 khác (vd thêm cột Đã hủy) thì chỉ sửa mảng này.
// Kéo thả (CEO, Quản lý kinh doanh — can.dragKanban) đi theo luật có sẵn, không luật mới: mọi cặp trạng thái đều chuyển được; vào Đã hủy bắt
// buộc lý do (cancelReasonProblem); vào Đang hoạt động máy chủ kiểm pháp nhân / PIC / đầu mối (setCustomerStatus) → báo đúng điều thiếu, thẻ
// về cột cũ. THUẦN. Test: clients-status-board-model.test.ts.

/** Cột Kanban theo thứ tự mockup: Đang chào hàng · Đang đàm phán HĐ · Đang hoạt động · Tạm hoãn · Đã kết thúc. Không có cột Đã hủy (Q2). */
export const KANBAN_LANES: readonly ClientStatusValue[] = ["PITCHING", "NEGOTIATING", "ACTIVE", "PAUSED", "INACTIVE"];

/** Vùng thả "Hủy" (chỉ hiện khi đang kéo) — khách sang Đã hủy, rời khỏi Kanban khi không có cột Đã hủy. */
export const KANBAN_CANCEL_STATUS: ClientStatusValue = "CANCELLED";

export interface KanbanLane<T> {
  status: ClientStatusValue;
  cards: T[];
}

/** Xếp khách vào cột theo trạng thái; khách ở trạng thái không có cột (Đã hủy khi 5 cột) không hiện. Trong cột: mã CUS tăng dần. */
export function buildKanbanLanes<T extends { status: string; code: string | null; name: string }>(
  rows: readonly T[],
  lanes: readonly ClientStatusValue[] = KANBAN_LANES,
): KanbanLane<T>[] {
  return lanes.map((status) => ({ status, cards: rows.filter((r) => r.status === status).sort(compareClientRows) }));
}

/** Một lần thả thẻ: không đổi gì (thả lại cột cũ) · hỏi lý do hủy trước · lưu ngay. */
export type KanbanMove = "none" | "askReason" | "save";

export function planKanbanMove(from: ClientStatusValue, to: ClientStatusValue): KanbanMove {
  if (from === to) return "none";
  return cancelReasonProblem({ from, to, reason: null }) === CLIENT_STATUS_MSG.cancelReasonRequired ? "askReason" : "save";
}

/** Lỗi của ô "Lý do hủy" (bỏ trống / quá 500 ký tự) theo đúng luật hủy; null = lưu được. */
export function cancelReasonError(text: string): string | null {
  return cancelReasonProblem({ from: null, to: KANBAN_CANCEL_STATUS, reason: cleanCancelReason(text) });
}

/** Trạng thái chọn được ở nút "Đổi trạng thái" trên thẻ (điện thoại — không kéo thả): các cột khác cột hiện tại + Hủy. */
export function moveTargets(from: ClientStatusValue, lanes: readonly ClientStatusValue[] = KANBAN_LANES): ClientStatusValue[] {
  const targets = lanes.filter((s) => s !== from);
  return from === KANBAN_CANCEL_STATUS || targets.includes(KANBAN_CANCEL_STATUS) ? targets : [...targets, KANBAN_CANCEL_STATUS];
}

/** Trạng thái đang hiện = trạng thái đã lưu, trừ thẻ vừa kéo đang chờ / đã lưu xong (ghi đè tạm tới khi trang nạp lại). */
export function withStatusOverrides<T extends { id: string; status: ClientStatusValue }>(
  rows: readonly T[],
  overrides: ReadonlyMap<string, ClientStatusValue>,
): T[] {
  if (overrides.size === 0) return rows as T[];
  return rows.map((r) => {
    const s = overrides.get(r.id);
    return s && s !== r.status ? { ...r, status: s } : r;
  });
}
