// Plan của dự án do Agent PO (bot ở ô "Agent lên plan" — PIC là người) lên — Epic + US để đạt các chỉ tiêu (docs/agent-pipeline/README.md —
// "Dự án do agent lên plan"). Trạng thái lưu ở space_project.planStatus — từ 2026-11-17 CHỈ là dấu "PO đang làm / đã gửi lượt đề xuất",
// không gác việc nào: người duyệt TỪNG việc PO đề xuất (src/lib/projects/plan-item.ts). "can-sua" = người nhờ PO đề xuất thêm / sửa.
// da-duyet: dự án duyệt theo cách cũ (cả plan) — giữ để đọc. THUẦN — có test.

export const PLAN_STATUSES = ["dang-len-plan", "cho-duyet", "can-sua", "da-duyet"] as const;
export type PlanStatus = (typeof PLAN_STATUSES)[number];

/** Viên trạng thái trên trang dự án / danh sách Projects. null = không hiện viên nào. */
export interface PlanChip {
  /** working = Agent PO đang đề xuất; asked = người vừa nhờ PO đề xuất thêm / sửa; review = có việc chờ người duyệt / chờ PO sửa. */
  tone: "working" | "asked" | "review";
  text: string;
}

/**
 * Duyệt TỪNG việc nên không còn "plan đã duyệt" hay "PO đã gửi đề xuất" treo mãi: chỉ báo PO khi bot thật sự đang đề xuất (dang-len-plan)
 * hoặc vừa được nhờ (can-sua); ngoài ra đếm việc PO đề xuất còn chờ duyệt · cần sửa (planReviewCounts) — hết thì không hiện gì.
 */
export function planChipOf(status: PlanStatus | null, counts: { pending: number; needsChanges: number }): PlanChip | null {
  if (status === null) return null;
  if (status === "dang-len-plan") return { tone: "working", text: "Agent PO đang đề xuất" };
  if (status === "can-sua") return { tone: "asked", text: "Đã nhờ PO đề xuất thêm" };
  const { pending, needsChanges } = counts;
  if (pending > 0) return { tone: "review", text: `${pending} việc chờ duyệt${needsChanges > 0 ? ` · ${needsChanges} cần sửa` : ""}` };
  return needsChanges > 0 ? { tone: "review", text: `${needsChanges} việc cần sửa` } : null;
}

export function isPlanStatus(value: unknown): value is PlanStatus {
  return typeof value === "string" && (PLAN_STATUSES as readonly string[]).includes(value);
}

/** Giá trị trong DB → PlanStatus | null (giá trị lạ coi như chưa có plan). */
export function toPlanStatus(value: string | null | undefined): PlanStatus | null {
  return isPlanStatus(value) ? value : null;
}

/** Bot PIC được chuyển: null / can-sua → dang-len-plan → cho-duyet. Không bao giờ lên da-duyet. */
const BOT_MOVES: Record<PlanStatus | "null", readonly PlanStatus[]> = {
  null: ["dang-len-plan"],
  "can-sua": ["dang-len-plan"],
  "dang-len-plan": ["cho-duyet"],
  "cho-duyet": [],
  "da-duyet": [],
};

export function canBotMovePlan(from: PlanStatus | null, to: PlanStatus): boolean {
  return BOT_MOVES[from ?? "null"].includes(to);
}

/** Plan cần Agent PO làm tiếp (đếm vào /pending `plan` — cùng việc can-sua: plan-item.ts planNeedsAgentWork): chưa lên, hoặc người nhờ đề xuất thêm / sửa. */
export function planNeedsAgent(status: PlanStatus | null): boolean {
  return status === null || status === "can-sua";
}

export const PLAN_NOTE_MAX = 5000;
