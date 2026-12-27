import type { AssigneeKind } from "@/lib/work-kind/work-kind-model";
import { DEFAULT_GROUP_BY, type MyWorkGroupBy, type PlanFilters, type PlanPriority } from "@/lib/my-work-plan-model";

// OGS-315 — nút "Lọc" (máy tính: khung mở ra; điện thoại: tấm Lọc) của màn Việc của tôi. THUẦN (client + test my-work-filter-model.test.ts).
//  - Khung Lọc máy tính gồm 4 mục: Ưu tiên (P0–P2) · Chờ người khác · Việc Dev/Agent (Ẩn = Người · Chỉ Dev/Agent · Tất cả) · Nhóm theo.
//    Phạm vi, 6 ô trạng thái, ô tìm, Ngày / Tuần / Tháng / Focus nằm ngoài. Ô Không gian máy tính bỏ (trùng cột trái), ?ws= vẫn lọc.
//  - Số trên nút = số MỤC đang khác mặc định (Ưu tiên chọn nhiều mức vẫn tính 1). Mục không hiện (bộ chuyển Dev/Agent ẩn với người không
//    có việc Dev/Agent; Nhóm theo chỉ ở phạm vi khác Của tôi) → không đếm. Máy tính và điện thoại cùng dùng countFilterPanel.
//  - Điện thoại: tấm Lọc còn Không gian, Phạm vi, Dự án, Trạng thái → mỗi mục đang khác mặc định cộng thêm 1 (countMobileFilters).

/** Mặc định của mục "Việc Dev/Agent": Ẩn (= Người). */
export const DEFAULT_DEV_AGENT_KIND: AssigneeKind = "people";

export interface FilterPanelState {
  priorities: readonly PlanPriority[];
  waiting?: boolean;
  /** Lựa chọn Việc Dev/Agent — null = mục không hiện. */
  kind: AssigneeKind | null;
  /** Nhóm theo — null = mục không hiện. */
  groupBy: MyWorkGroupBy | null;
}

/** Từng mục của khung Lọc đang khác mặc định (đúng thứ tự trong khung). */
export function activeFilterPanelItems(state: FilterPanelState): ("priority" | "waiting" | "kind" | "groupBy")[] {
  const items: ("priority" | "waiting" | "kind" | "groupBy")[] = [];
  if (state.priorities.length > 0) items.push("priority");
  if (state.waiting === true) items.push("waiting");
  if (state.kind !== null && state.kind !== DEFAULT_DEV_AGENT_KIND) items.push("kind");
  if (state.groupBy !== null && state.groupBy !== DEFAULT_GROUP_BY) items.push("groupBy");
  return items;
}

/** Số trên nút Lọc (máy tính). 0 → nút không hiện số. */
export function countFilterPanel(state: FilterPanelState): number {
  return activeFilterPanelItems(state).length;
}

export interface MobileFilterState extends FilterPanelState {
  /** Ô Không gian (null = mọi Không gian). */
  workspace: string | null;
  /** Phạm vi đang khác "Của tôi" (chỉ khi tài khoản có hơn 1 phạm vi). */
  scopeChanged: boolean;
  /** Dự án đang lọc (null = mọi dự án). */
  project: string | null;
  /** Trạng thái đang khác mặc định (Chưa xong). */
  statusChanged: boolean;
}

/** Số trên nút Lọc điện thoại: như máy tính + Không gian + Phạm vi + Dự án + Trạng thái (các mục chỉ tấm Lọc điện thoại có). */
export function countMobileFilters(state: MobileFilterState): number {
  return (
    countFilterPanel(state) +
    (state.workspace !== null ? 1 : 0) +
    (state.scopeChanged ? 1 : 0) +
    (state.project !== null ? 1 : 0) +
    (state.statusChanged ? 1 : 0)
  );
}

/** Bộ lọc của kế hoạch sau khi bấm "Đặt lại" trong khung Lọc: bỏ Ưu tiên + Chờ người khác (giữ ô trạng thái, Không gian). */
export function resetFilterPanelFilters(filters: PlanFilters): PlanFilters {
  return { ...filters, priorities: [], waiting: false };
}

/**
 * Màn máy tính "đang lọc" (hiện "Xoá bộ lọc" + màn trống có "Đặt lại bộ lọc"): ô trạng thái khác Tất cả · Không gian (cột trái / ?ws=) ·
 * ô tìm · hoặc có mục trong khung Lọc khác mặc định.
 */
export function isPlanFiltered(input: { filters: PlanFilters; search: string; panel: FilterPanelState }): boolean {
  const { filters, search, panel } = input;
  return filters.status !== "all" || filters.workspace !== null || search.trim() !== "" || countFilterPanel(panel) > 0;
}
