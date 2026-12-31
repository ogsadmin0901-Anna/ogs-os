import { compareClientRows } from "@/lib/crm/clients-screen-model";
import { CLIENT_STATUS_MSG, cancelReasonProblem, cleanCancelReason, type ClientStatusValue } from "@/lib/crm/client-status-model";

// OGS-357 — Kanban của tab Danh sách (?tab=list&view=kanban), thay bảng "Trạng thái hồ sơ" cũ của OGS-292. Cột lấy từ MỘT mảng cấu hình
// KANBAN_LANES: mỗi cột chứa 1 hay nhiều trạng thái khách (client-status-model.ts) + trạng thái lưu khi thả thẻ vào cột.
// OGS-378 (Anna chốt 29/12): vẫn 5 cột, cột thứ 4 "Tạm hoãn / Đã hủy" gộp PAUSED + CANCELLED — thẻ Đã hủy KHÔNG ẩn, số đếm = cả hai.
// Kéo thả (CEO, Quản lý kinh doanh — can.dragKanban): vào Đã hủy bắt buộc lý do (cancelReasonProblem — chỉ qua vùng Hủy / mục "Hủy
// khách…"); thả vào cột Tạm hoãn / Đã hủy = Tạm hoãn; thả lại cột đang chứa thẻ (kể cả thẻ Đã hủy vào cột Tạm hoãn / Đã hủy — G3) →
// không đổi gì. Cột khác theo luật đổi trạng thái OGS-394 (máy chủ kiểm ở setCustomerStatus — khách mới sang 3 cột đầu chỉ CEO; chọn tay
// không kiểm pháp nhân / PIC / đầu mối) → lỗi thì báo đúng câu (kèm bước cần làm), thẻ về cột cũ. THUẦN. Test: clients-status-board-model.test.ts.

/** Một cột Kanban: `key` ổn định (data-kanban-lane), các trạng thái hiện trong cột, trạng thái lưu khi thả thẻ vào cột. */
export interface KanbanLaneConfig {
  key: string;
  statuses: readonly ClientStatusValue[];
  dropStatus: ClientStatusValue;
}

const single = (status: ClientStatusValue): KanbanLaneConfig => ({ key: status, statuses: [status], dropStatus: status });

/** Cột Kanban theo thứ tự: Đang chào dịch vụ · Đang đàm phán HĐ · Đang hoạt động · Tạm hoãn / Đã hủy · Đã kết thúc (OGS-378). */
export const KANBAN_LANES: readonly KanbanLaneConfig[] = [
  single("PITCHING"),
  single("NEGOTIATING"),
  single("ACTIVE"),
  { key: "PAUSED_CANCELLED", statuses: ["PAUSED", "CANCELLED"], dropStatus: "PAUSED" },
  single("INACTIVE"),
];

/** Vùng thả "Hủy" (chỉ hiện khi đang kéo) — khách sang Đã hủy (bắt buộc lý do), thẻ nằm ở cột chứa Đã hủy. */
export const KANBAN_CANCEL_STATUS: ClientStatusValue = "CANCELLED";

export interface KanbanLane<T> extends KanbanLaneConfig {
  cards: T[];
}

/** Xếp khách vào cột chứa trạng thái của khách; khách ở trạng thái không có cột nào thì không hiện. Trong cột: mã CUS tăng dần. */
export function buildKanbanLanes<T extends { status: string; code: string | null; name: string }>(
  rows: readonly T[],
  lanes: readonly KanbanLaneConfig[] = KANBAN_LANES,
): KanbanLane<T>[] {
  return lanes.map((lane) => ({
    ...lane,
    cards: rows.filter((r) => (lane.statuses as readonly string[]).includes(r.status)).sort(compareClientRows),
  }));
}

/** Thả thẻ đang ở `from` vào cột `lane` → trạng thái cần lưu; null = thẻ đã ở cột đó (không đổi gì — G3). */
export function laneDropStatus(from: ClientStatusValue, lane: KanbanLaneConfig): ClientStatusValue | null {
  return lane.statuses.includes(from) ? null : lane.dropStatus;
}

/** Một lần thả thẻ: không đổi gì (thả lại cột cũ) · hỏi lý do hủy trước · lưu ngay. */
export type KanbanMove = "none" | "askReason" | "save";

export function planKanbanMove(from: ClientStatusValue, to: ClientStatusValue | null): KanbanMove {
  if (to == null || from === to) return "none";
  return cancelReasonProblem({ from, to, reason: null }) === CLIENT_STATUS_MSG.cancelReasonRequired ? "askReason" : "save";
}

/** Lỗi của ô "Lý do hủy" (bỏ trống / quá 500 ký tự) theo đúng luật hủy; null = lưu được. */
export function cancelReasonError(text: string): string | null {
  return cancelReasonProblem({ from: null, to: KANBAN_CANCEL_STATUS, reason: cleanCancelReason(text) });
}

/**
 * Trạng thái chọn được ở nút "Đổi trạng thái" trên thẻ (điện thoại — không kéo thả): trạng thái lưu của các cột khác + Hủy. Thẻ Đã hủy được
 * chọn "Tạm hoãn" dù cùng cột (G3 — cách mở lại khách đã hủy ngay trên Kanban, tránh lỡ tay khi kéo).
 */
export function moveTargets(from: ClientStatusValue, lanes: readonly KanbanLaneConfig[] = KANBAN_LANES): ClientStatusValue[] {
  const targets = lanes.map((l) => l.dropStatus).filter((s) => s !== from);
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
