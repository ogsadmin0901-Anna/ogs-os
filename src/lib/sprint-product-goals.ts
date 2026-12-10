import { z } from "zod";

// Goal của sprint theo từng sản phẩm (owner 2026-10-28: "Sprint quản lý goal theo từng sản phẩm, goal của từng sản phẩm
// sẽ mang qua tab theo sản phẩm trong Calendar … hiện theo tuần đó"). Module THUẦN (client + server + node:test).
// Lưu: bảng sprint_product_goal (1 dòng / sprint × sản phẩm). Sửa: Edit Sprint → "Goal theo sản phẩm".
// Hiện: Calendar → "Theo sản phẩm" (src/lib/product-week/load.ts) — sprint có ngày trùng tuần đang xem.

/** Trần số sản phẩm mỗi sprint + độ dài 1 goal (server kiểm lại). */
export const SPRINT_PRODUCT_GOALS_MAX = 30;
export const SPRINT_PRODUCT_GOAL_MAX_LENGTH = 5000;

export interface SprintProductGoalInput {
  productId: string;
  goal: string;
}

/** 1 dòng nháp trong form (goal có thể trống / chưa chọn sản phẩm). */
export interface SprintProductGoalDraft {
  key: string;
  productId: string;
  goal: string;
}

export const sprintProductGoalsSchema = z
  .array(
    z
      .object({
        productId: z.string().trim().min(1, "Chọn sản phẩm cho goal"),
        goal: z.string().max(SPRINT_PRODUCT_GOAL_MAX_LENGTH, "Goal của sản phẩm quá dài"),
      })
      .strict(),
  )
  .max(SPRINT_PRODUCT_GOALS_MAX, `Tối đa ${SPRINT_PRODUCT_GOALS_MAX} sản phẩm mỗi sprint`)
  .refine((rows) => new Set(rows.map((row) => row.productId)).size === rows.length, "Mỗi sản phẩm chỉ 1 goal trong sprint");

/**
 * Nháp form → danh sách lưu: bỏ dòng goal trống (kể cả chưa chọn sản phẩm), cắt khoảng trắng 2 đầu, giữ thứ tự nhập.
 * Dòng có goal mà chưa chọn sản phẩm / trùng sản phẩm → lỗi để form báo (không lặng lẽ bỏ).
 */
/** Mã lỗi để màn hình hiện theo ngôn ngữ (OGS-73); `error` giữ câu tiếng Việt cho nơi khác. */
export type SprintGoalDraftError = "missingProduct" | "duplicateProduct";

export function draftsToGoals(drafts: readonly SprintProductGoalDraft[]): { goals: SprintProductGoalInput[]; error: string | null; errorCode: SprintGoalDraftError | null } {
  const goals: SprintProductGoalInput[] = [];
  const seen = new Set<string>();
  for (const draft of drafts) {
    const goal = draft.goal.trim();
    if (!goal) continue;
    if (!draft.productId) return { goals, error: "Chọn sản phẩm cho goal", errorCode: "missingProduct" };
    if (seen.has(draft.productId)) return { goals, error: "Mỗi sản phẩm chỉ 1 goal trong sprint", errorCode: "duplicateProduct" };
    seen.add(draft.productId);
    goals.push({ productId: draft.productId, goal });
  }
  return { goals, error: null, errorCode: null };
}

