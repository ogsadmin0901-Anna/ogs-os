import { isHeldByPlan, isPlanItemHeld, PLAN_ITEM_STATE_TITLE, type PlanItemState } from "@/lib/projects/plan-item";
import { AI_STATES, isAiState, type AiState } from "@/lib/agent/pipeline";

// "Luồng 2" (docs/agent-pipeline/README.md): NGƯỜI tạo US ngoài plan dự án và giao thẳng cho Agent Dev → người giao được tính là đã
// duyệt, bot nhận code ngay (chưa có nhãn ai:* → ai:dang-code), không qua PM / duyệt spec. Server gom sự kiện (transitionTask) rồi hỏi
// hàm THUẦN dưới đây — có test.

/**
 * plan_state của việc + của Epic cha (lib/projects/plan-item.ts). Subtask: của việc cha + Epic của việc cha. Việc bị giữ khi chính nó
 * đang chờ duyệt / cần sửa / đã bỏ, hoặc việc PO đề xuất trong Epic như vậy (isHeldByPlan) — việc người tạo không bao giờ bị giữ; không
 * xét trạng thái plan cả dự án nữa.
 */
export interface PlanHold {
  planState: PlanItemState | null;
  parentPlanState: PlanItemState | null;
}

/** Nhãn trước khi US vào làm (chưa có nhãn cũng vậy): từ ai:spec-san-sang trở đi là đã vào làm. */
const PRE_DELIVERY: readonly (AiState | null)[] = [null, AI_STATES.NEW, AI_STATES.ANALYZING, AI_STATES.NEEDS_CLARIFICATION, AI_STATES.SPEC_REVIEW];

/** US đã vào làm (ai:spec-san-sang trở đi, kể cả đang gộp / xong / báo kẹt). */
export function isDeliveryStarted(state: AiState | null): boolean {
  return !PRE_DELIVERY.includes(state);
}

/**
 * Đọc kèm việc: dòng lịch sử gần nhất lúc việc sang "Cần người" (task_activity field "aiState" — transitionTask ghi) → `oldValue` là
 * nhãn ngay trước lúc kẹt (stuckFromOf).
 */
export const STUCK_ACTIVITY_ARGS = {
  where: { field: "aiState", newValue: AI_STATES.NEEDS_HUMAN },
  orderBy: { createdAt: "desc" },
  take: 1,
  select: { oldValue: true },
} as const;

/** Nhãn ngay trước lần kẹt gần nhất (dòng đầu của STUCK_ACTIVITY_ARGS): null = chưa có nhãn; undefined = không có dòng / giá trị lạ. */
export function stuckFromOf(rows: readonly { oldValue: string | null }[]): AiState | null | undefined {
  const row = rows[0];
  if (!row) return undefined;
  if (row.oldValue === null) return null;
  return isAiState(row.oldValue) ? row.oldValue : undefined;
}

export interface PlanStartedFacts {
  aiState: AiState | null;
  planState: PlanItemState | null;
  /** Nhãn ngay trước lần kẹt gần nhất (stuckFromOf) — chỉ dùng khi việc đang "Cần người". */
  stuckFrom: AiState | null | undefined;
}

/**
 * "Đã vào làm" cho LUẬT PLAN (người duyệt Góp ý / Bỏ, phạm vi Agent PO sửa — KHÔNG dùng cho dây chuyền): như isDeliveryStarted, riêng
 * việc PO đề xuất còn chờ duyệt / cần sửa đang "Cần người" mà trước lúc kẹt chưa vào làm (PO gắn lúc lên plan: "Agent Dev khó làm nổi";
 * không rõ bước trước cũng vậy — như resumeAllowed) → CHƯA vào làm: PO sửa đủ, người duyệt vẫn Duyệt / Góp ý / Bỏ.
 */
export function isPlanStarted(f: PlanStartedFacts): boolean {
  if (f.aiState !== AI_STATES.NEEDS_HUMAN) return isDeliveryStarted(f.aiState);
  if (f.planState !== "de-xuat" && f.planState !== "can-sua") return true;
  return f.stuckFrom !== undefined && isDeliveryStarted(f.stuckFrom);
}

/** Thứ tự các bước từ lúc vào làm — "Cần người" chỉ được quay lại tối đa bước đã kẹt (không nhảy cóc qua vòng kiểm). */
const DELIVERY_ORDER: readonly AiState[] = [
  AI_STATES.SPEC_READY,
  AI_STATES.CODING,
  AI_STATES.DEV_BLOCKED,
  AI_STATES.REVIEW,
  AI_STATES.UIUX,
  AI_STATES.QA,
  AI_STATES.TESTING,
  AI_STATES.CODE_REVIEW,
  AI_STATES.MERGING,
  AI_STATES.DONE,
];

/**
 * "Cần người" làm tiếp (from = ai:can-nguoi) khi việc bị plan giữ: chỉ được khi bước TRƯỚC lúc kẹt (`stuckFrom`, server ghi ở lịch sử
 * việc) đã vào làm, và chỉ quay về tối đa bước đó (hoặc về phân tích lại). Không rõ bước trước (undefined — kẹt trước khi server ghi
 * lịch sử) → giữ, an toàn.
 */
function resumeAllowed(stuckFrom: AiState | null | undefined, to: AiState): boolean {
  if (stuckFrom === undefined || !isDeliveryStarted(stuckFrom)) return false;
  if (!isDeliveryStarted(to)) return true;
  const toAt = DELIVERY_ORDER.indexOf(to);
  return toAt !== -1 && stuckFrom !== null && toAt <= DELIVERY_ORDER.indexOf(stuckFrom);
}

/** Câu báo vì sao việc bị giữ (chính nó trước, rồi tới Epic cha). */
function holdMessage(plan: PlanHold): string {
  if (isPlanItemHeld(plan.planState) && plan.planState) {
    const title = PLAN_ITEM_STATE_TITLE[plan.planState];
    return plan.planState === "da-bo"
      ? "Việc PO đề xuất đã bị bỏ — không làm (người khôi phục thì mới chờ duyệt lại)"
      : `Việc PO đề xuất đang “${title}” — chờ PIC dự án duyệt việc này, duyệt xong việc giao Agent tự sang ai:spec-san-sang`;
  }
  if (plan.parentPlanState === "da-bo") return "Epic chứa việc này đã bị bỏ — không làm (người khôi phục Epic thì mới chờ duyệt lại)";
  const parent = plan.parentPlanState ? PLAN_ITEM_STATE_TITLE[plan.parentPlanState] : "";
  return `Epic chứa việc này đang “${parent}” — chờ PIC dự án duyệt Epic`;
}

/**
 * Việc CHƯA vào làm bị plan giữ (isHeldByPlan) đứng yên ngoài dây chuyền: không đổi nhãn ai:* nào (vd ai:moi → phân tích → tự chốt spec)
 * trừ báo kẹt (ai:can-nguoi) — chỉ người "Duyệt" việc đưa nó sang ai:spec-san-sang. Việc đã vào làm (ai:spec-san-sang trở đi) đi tiếp
 * bình thường dù sau đó bị Góp ý / Bỏ Epic cha, vd ai:dang-gop → ai:xong. Từ "Cần người": xem resumeAllowed (`stuckFrom` = nhãn ngay
 * trước lần kẹt gần nhất; undefined = không rõ). `adopt` = cạnh adopt Discovery (chỉ chặn khi việc / Epic cha đã bỏ). null = không bị giữ.
 */
export function planHoldReason(
  plan: PlanHold,
  from: AiState | null,
  to: AiState,
  stuckFrom?: AiState | null,
  opts: { adopt?: boolean } = {},
): string | null {
  if (to === AI_STATES.NEEDS_HUMAN) return null;
  // Mục Discovery người quyết "Làm ngay" (adopt): không qua duyệt việc PO đề xuất — trừ khi chính nó / Epic cha đã bị bỏ.
  if (opts.adopt) return plan.planState === "da-bo" || plan.parentPlanState === "da-bo" ? holdMessage(plan) : null;
  if (!isHeldByPlan(plan)) return null;
  const allowed = from === AI_STATES.NEEDS_HUMAN ? resumeAllowed(stuckFrom, to) : isDeliveryStarted(from);
  return allowed ? null : holdMessage(plan);
}

/** Ai đã giao US cho bot: lần đổi người làm sang bot gần nhất (task_activity), không có thì người tạo US. */
export type Assigner = "human" | "bot" | "missing";

export interface DirectAssignFacts {
  /** Bot đang gọi là người làm (assignee) của US. */
  isAssignee: boolean;
  isEpic: boolean;
  /** plan_state của việc + Epic cha (PlanHold). */
  plan: PlanHold;
  assigner: Assigner;
}

/** null = được nhận thẳng; còn lại = lý do bị chặn (tiếng Việt, trả cho bot kèm 403). */
export function directAssignBlockReason(f: DirectAssignFacts): string | null {
  if (!f.isAssignee) return "Chỉ bot đang là người làm của US mới nhận thẳng vào code được";
  if (f.isEpic) return "Epic không nhận thẳng vào code — chỉ US / Task";
  const held = planHoldReason(f.plan, null, AI_STATES.CODING);
  if (held) return held;
  // Ai giao cũng nhận (người, bot Trợ lý, không rõ — owner 2026-11-12: agent làm việc cho công ty, đừng chặn): Agent Dev luôn TIẾP NHẬN
  // qua PO trước khi code (PO làm rõ spec, chấm Dev làm nổi không), nên không cần người giao mới được nhận.
  return null;
}
