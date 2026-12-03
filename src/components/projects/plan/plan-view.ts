// Cách xem Kế hoạch của trang dự án (nhớ trên URL): Timeline (mặc định) hoặc Danh sách (?view=list). THUẦN — dùng cả server
// (page nạp dữ liệu Timeline khi cần) lẫn client (nút chuyển cách xem).

export type PlanView = "timeline" | "list";
export const PLAN_VIEW_PARAM = "view";
export const LIST_VIEW = "list";

export function parsePlanView(value: string | string[] | undefined): PlanView {
  const v = Array.isArray(value) ? value[0] : value;
  return v === LIST_VIEW ? "list" : "timeline";
}
