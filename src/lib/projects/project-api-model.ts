// OGS-177 — POST /api/v1/projects: tạo dự án NỘI BỘ (không có Client), giữ đúng cách tạo hiện có (server action createProject — quyền "tạo dự
// án" của space như hôm nay). Thân yêu cầu snake_case như các API /api/v1 khác → đổi sang tên trường của createProject. Gửi annex_id /
// contract_id ở đây → 400. OGS-368: có client_id → Tạo Project có Client theo báo giá + email (project-issue-server.ts). THUẦN — test:
// annex-model.test.ts, project-issue-model.test.ts.

import { ANNEX_MSG } from "@/lib/annexes/annex-model";

/** snake_case (API) → tên trường của createProject (src/lib/projects/types.ts CreateProjectInput). */
export const PROJECT_API_FIELDS: Readonly<Record<string, string>> = {
  space_id: "spaceId",
  name: "name",
  start_date: "startDate",
  end_date: "endDate",
  owner_id: "ownerId",
  product_id: "productId",
  goal_note: "goalNote",
  visibility: "visibility",
  member_ids: "memberIds",
  is_internal: "isInternal",
  service_category_id: "serviceCategoryId",
  channel: "channel",
  goal_kpi: "goalKpi",
  nmv_target: "nmvTarget",
  approved_budget: "approvedBudget",
  budget_currency: "budgetCurrency",
  measure_from: "measureFrom",
  measure_to: "measureTo",
};

const ISSUE_ONLY_FIELDS = ["annex_id", "contract_id", "contract_status"];

/** Thân POST /api/v1/projects là Tạo Project có Client (OGS-368) — có client_id. */
export const isClientProjectBody = (body: Record<string, unknown>): boolean => Object.prototype.hasOwnProperty.call(body, "client_id");

/** Thân POST /api/v1/projects → input của createProject (kiểm chi tiết ở createProject). Trường lạ / trường chỉ cấp qua Cấp PRJ → lỗi 400. */
export function projectCreateInputOf(body: Record<string, unknown>): { input: Record<string, unknown> } | { error: string } {
  const input: Record<string, unknown> = {};
  for (const [key, raw] of Object.entries(body)) {
    if (ISSUE_ONLY_FIELDS.includes(key)) return { error: ANNEX_MSG.projectLinkNotAllowed };
    const field = PROJECT_API_FIELDS[key];
    if (!field) return { error: ANNEX_MSG.unknownField.replace("{field}", key) };
    input[field] = raw;
  }
  return { input };
}
