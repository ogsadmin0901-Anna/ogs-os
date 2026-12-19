import "server-only";
import type { AuthzSession } from "@/lib/authz";
import { loadMyWorkForScope } from "@/lib/my-work-scope";
import { buildPlan, planApiDto, type PlanQuery } from "@/lib/my-work-plan-model";
import type { MyWorkData } from "@/lib/my-work-types";

// OGS-173 — HÀM LẤY VIỆC DÙNG CHUNG của kế hoạch Ngày / Tuần / Tháng:
//  - loadTaskPlanData: kiểm quyền phạm vi (Của tôi / Team / Toàn công ty — my-work-scope.ts) + tải việc theo khoảng ngày của chế độ
//    (src/lib/my-work.ts, không trần 300). Màn web gọi qua server action getMyTasks (src/actions/my-tasks.ts), lọc / đếm ở client bằng
//    CÙNG luật (my-work-plan-model.ts → buildPlan) để bấm lọc không phải tải lại.
//  - loadTaskPlan: như trên + áp bộ lọc ô trạng thái / ưu tiên / Không gian → JSON của GET /api/v1/tasks.

export function loadTaskPlanData(
  session: AuthzSession,
  query: Pick<PlanQuery, "scope" | "view" | "from">,
  now: Date = new Date(),
): Promise<MyWorkData> {
  return loadMyWorkForScope(session, query.scope, now, { view: query.view, from: query.from });
}

export async function loadTaskPlan(session: AuthzSession, query: PlanQuery, now: Date = new Date()): Promise<Record<string, unknown>> {
  const data = await loadTaskPlanData(session, query, now);
  const result = buildPlan(data.entries, {
    view: query.view,
    anchor: query.from,
    filters: { status: query.status, priorities: query.priorities, workspace: query.workspace },
    now,
  });
  return planApiDto(query, result, now, data.capped);
}
