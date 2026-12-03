// Việc PO đề xuất CHƯA duyệt (plan_state de-xuat / can-sua / da-bo) không phải việc thật: không hiện ở Backlog, sprint, Calendar /
// tuần, Việc của tôi, báo cáo / KPI, Timeline của space, nguồn việc chiến dịch marketing (owner 2026-11-18). Chỉ hiện ở trang dự án
// (nơi duyệt) và khi mở thẳng bằng link / tìm kiếm. Việc người tạo (null) và việc đã duyệt (da-duyet) hiện bình thường — duyệt xong
// việc hiện đúng sprint PO đã đặt, không cần đổi dữ liệu. Subtask theo việc cha. API agent KHÔNG lọc (bot vẫn đọc đề xuất). THUẦN — test
// ở plan-visibility.test.ts.

import type { Prisma } from "@prisma/client";
import { toPlanItemState, type PlanItemState } from "@/lib/projects/plan-item";

/** plan_state của việc thật: null (việc người tạo) hoặc đã duyệt. */
export const VISIBLE_PLAN_STATES: readonly (PlanItemState | null)[] = [null, "da-duyet"];

/** Việc có plan_state này là việc thật (hiện ở danh sách / được đếm) không. Giá trị lạ = việc người tạo. */
export function isVisibleWork(planState: string | null | undefined): boolean {
  return VISIBLE_PLAN_STATES.includes(toPlanItemState(planState));
}

/**
 * Điều kiện Prisma "việc thật" cho mọi danh sách / số đếm work item. Viết dạng OR (không NOT trên cột tuỳ chọn — SQL không loại nhầm
 * dòng NULL). Trả object mới mỗi lần gọi.
 */
export function visibleWorkWhere(): Prisma.WorkItemWhereInput {
  return { OR: [{ planState: null }, { planState: "da-duyet" }] };
}

/** Subtask (bảng subtask) theo việc cha: việc cha là việc thật. */
export function visibleSubtaskWhere(): Prisma.SubtaskWhereInput {
  return { workItem: { is: visibleWorkWhere() } };
}
