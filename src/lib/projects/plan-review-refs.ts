// Duyệt việc PO đề xuất ngay trên Timeline của dự án (owner 2026-11-18: "Timeline của project cũng phải có phần duyệt US"). THUẦN
// (test: plan-review-refs.test.ts): từ các nhóm của trang dự án (getProjectDetail — server đã tính `started`, trạng thái Epic cha) → dữ
// liệu cho chip + nút Duyệt / Góp ý / Bỏ trên từng dòng Timeline (src/components/projects/plan/plan-review-controls.tsx — cùng luật, cùng
// server action reviewPlanItems với Danh sách; không có luật riêng ở đây).

import type { PlanItemState } from "@/lib/projects/plan-item";
import type { ProjectEpicGroup } from "@/lib/projects/types";

/** 1 Epic / việc PO đề xuất trên Timeline (cùng hình dạng PlanItemRef của plan-review-controls + góp ý gần nhất). */
export interface PlanReviewRef {
  id: string;
  /** Mã (KEY-12), chưa có mã → tên — nhãn đọc màn hình + tiêu đề hộp góp ý. */
  label: string;
  state: PlanItemState;
  started: boolean;
  isEpic: boolean;
  /** plan_state của Epic cha (chỉ US / Task). */
  parentState?: PlanItemState | null;
  note: string | null;
}

/** id Epic / việc → PlanReviewRef, chỉ những dòng PO đề xuất (plan_state khác null). */
export function planReviewRefs(groups: readonly ProjectEpicGroup[]): Record<string, PlanReviewRef> {
  const out: Record<string, PlanReviewRef> = {};
  for (const g of groups) {
    if (g.planState !== null) {
      out[g.id] = { id: g.id, label: g.key || g.label, state: g.planState, started: false, isEpic: true, note: g.planNote };
    }
    for (const t of g.tasks) {
      if (t.planState === null) continue;
      out[t.id] = {
        id: t.id,
        label: t.key || t.title,
        state: t.planState,
        started: t.started,
        isEpic: false,
        parentState: g.planState,
        note: t.planNote,
      };
    }
  }
  return out;
}
