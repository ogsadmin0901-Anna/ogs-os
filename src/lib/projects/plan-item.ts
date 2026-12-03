// Duyệt TỪNG việc PO đề xuất trong dự án (docs/superpowers/specs/2026-11-17-project-per-item-approval-design.md). Lưu ở
// work_item.plan_state: null = việc người tạo / việc thường (không bao giờ bị plan chặn, PO không sửa); de-xuat → (Duyệt) da-duyet,
// (Góp ý) can-sua → bot sửa xong tự về de-xuat, (Bỏ) da-bo → (Khôi phục) de-xuat. THUẦN — có test (plan-item.test.ts).

import type { Prisma } from "@prisma/client";
import { planNeedsAgent, type PlanStatus } from "@/lib/projects/plan";

export const PLAN_ITEM_STATES = ["de-xuat", "can-sua", "da-duyet", "da-bo"] as const;
export type PlanItemState = (typeof PLAN_ITEM_STATES)[number];

/** Chữ trên chip / lịch sử việc. */
export const PLAN_ITEM_STATE_TITLE: Record<PlanItemState, string> = {
  "de-xuat": "Chờ duyệt",
  "can-sua": "Cần sửa",
  "da-duyet": "Đã duyệt",
  "da-bo": "Đã bỏ",
};

/** Field lịch sử việc (task_activity) khi đổi plan_state — work-item-activity hiện "Duyệt việc". */
export const PLAN_STATE_FIELD = "planState";

/**
 * 1 dòng lịch sử đổi plan_state (giá trị = chữ Chờ duyệt / Cần sửa / Đã duyệt / Đã bỏ). `note` (tuỳ chọn) nối sau giá trị mới, vd
 * "Đã duyệt — người sửa việc".
 */
export function planStateActivity(
  workItemId: string,
  userId: string,
  from: PlanItemState | null,
  to: PlanItemState | null,
  note?: string,
) {
  const title = to ? PLAN_ITEM_STATE_TITLE[to] : null;
  return {
    workItemId,
    userId,
    field: PLAN_STATE_FIELD,
    oldValue: from ? PLAN_ITEM_STATE_TITLE[from] : null,
    newValue: title && note ? `${title} — ${note}` : title,
  };
}

export function isPlanItemState(value: unknown): value is PlanItemState {
  return typeof value === "string" && (PLAN_ITEM_STATES as readonly string[]).includes(value);
}

/** Giá trị trong DB → PlanItemState | null (giá trị lạ coi như việc người tạo). */
export function toPlanItemState(value: string | null | undefined): PlanItemState | null {
  return isPlanItemState(value) ? value : null;
}

/** "po" = việc PO đề xuất (có plan_state), "nguoi" = việc người tạo. */
export type PlanItemOrigin = "po" | "nguoi";

export function planItemOrigin(state: PlanItemState | null): PlanItemOrigin {
  return state === null ? "nguoi" : "po";
}

/** Trạng thái giữ việc đứng ngoài dây chuyền agent (chưa duyệt / đang sửa / đã bỏ). */
const HELD: readonly PlanItemState[] = ["de-xuat", "can-sua", "da-bo"];

export function isPlanItemHeld(state: PlanItemState | null): boolean {
  return state !== null && HELD.includes(state);
}

/**
 * Việc bị plan giữ: CHÍNH nó đang chờ duyệt / cần sửa / đã bỏ, hoặc nó là việc PO đề xuất (plan_state khác null) mà Epic cha như vậy.
 * Việc NGƯỜI TẠO (null) không bao giờ bị giữ, kể cả trong Epic PO chưa duyệt (owner 2026-11-17). Không xét space_project.planStatus.
 * Việc đã vào làm (ai:spec-san-sang trở đi) không bị giữ lại — xem planHoldReason (lib/agent/direct-assign.ts); việc giao thẳng cho
 * bot không phải Dev (không có nhãn ai:*): giữ khi còn TO DO — directWorkHoldReason bên dưới.
 */
export function isHeldByPlan(f: { planState: PlanItemState | null; parentPlanState: PlanItemState | null }): boolean {
  return isPlanItemHeld(f.planState) || (f.planState !== null && isPlanItemHeld(f.parentPlanState));
}

/** plan_state không giữ việc: null (việc người tạo) hoặc da-duyet (isPlanItemHeld). */
const PLAN_FREE_WHERE: Prisma.WorkItemWhereInput = { OR: [{ planState: null }, { planState: "da-duyet" }] };

/**
 * Điều kiện Prisma "việc KHÔNG bị plan giữ" (isHeldByPlan): việc người tạo (luôn chạy, kể cả trong Epic PO chưa duyệt), hoặc việc PO đã
 * duyệt mà Epic cha là Epic người tạo / đã duyệt. Viết dạng "được phép" (OR), không dùng NOT trên cột / quan hệ tuỳ chọn — tránh SQL
 * loại nhầm dòng NULL.
 */
export function notHeldByPlanWhere(): Prisma.WorkItemWhereInput {
  return {
    OR: [{ planState: null }, { AND: [{ planState: "da-duyet" }, { OR: [{ parentId: null }, { parent: { is: PLAN_FREE_WHERE } }] }] }],
  };
}

// ---------- Việc giao thẳng cho bot (PO / Review / UI-UX / Tester / Research — không có nhãn ai:*) ----------

const TODO = "TODO";

export interface DirectHoldFacts {
  /** plan_state của việc + Epic cha. Subtask giao thẳng: của VIỆC CHA + Epic của việc cha (subtask không có plan_state riêng). */
  planState: PlanItemState | null;
  parentPlanState: PlanItemState | null;
  /** Trạng thái việc (subtask: của việc cha). */
  status: string;
  /** Chỉ subtask giao thẳng: trạng thái của chính subtask. */
  subtaskStatus?: string;
}

/**
 * Việc giao thẳng cho bot có bị plan giữ không — null = làm được; còn lại = lý do (tiếng Việt, trả cho bot). Cùng luật isHeldByPlan
 * như đường Agent Dev, nhưng CHỈ khi việc còn TO DO: việc đã Đang làm / Xong không bao giờ bị giữ lại (không làm đứt việc đang chạy).
 */
export function directWorkHoldReason(f: DirectHoldFacts): string | null {
  if (f.status !== TODO || (f.subtaskStatus !== undefined && f.subtaskStatus !== TODO)) return null;
  if (!isHeldByPlan(f)) return null;
  if (f.planState === "da-bo") return "Việc PO đề xuất đã bị bỏ — không làm (người khôi phục và duyệt lại thì mới làm)";
  if (isPlanItemHeld(f.planState) && f.planState) {
    return `Việc PO đề xuất đang “${PLAN_ITEM_STATE_TITLE[f.planState]}” — chưa làm được, chờ PIC dự án duyệt việc này`;
  }
  if (f.parentPlanState === "da-bo") return "Epic chứa việc này đã bị bỏ — không làm (người khôi phục Epic thì mới làm)";
  const parent = f.parentPlanState ? PLAN_ITEM_STATE_TITLE[f.parentPlanState] : "";
  return `Epic chứa việc này đang “${parent}” — chưa làm được, chờ PIC dự án duyệt Epic`;
}

/** Điều kiện Prisma của luật trên cho 1 work item: đã rời TO DO, hoặc không bị plan giữ. */
export function directWorkNotHeldWhere(): Prisma.WorkItemWhereInput {
  return { OR: [{ status: { not: TODO } }, notHeldByPlanWhere()] };
}

// ---------- Người duyệt (PIC dự án / admin) ----------

export type PlanReviewAction = "approve" | "changes" | "drop" | "restore";

export interface ReviewItemFacts {
  state: PlanItemState | null;
  /** Đã vào làm (ai:spec-san-sang trở đi). */
  started: boolean;
  isEpic: boolean;
  /** plan_state của Epic cha (US / Task); Epic → không dùng. */
  parentState: PlanItemState | null;
}

export type ReviewResult = { to: PlanItemState } | { error: string };

const HUMAN_ITEM = "Việc người tạo — không qua duyệt";
const STARTED = "Việc đã vào làm — không đổi được nữa";

/**
 * Luật 1 thao tác của người duyệt trên 1 việc PO đề xuất:
 * Duyệt: de-xuat | can-sua → da-duyet (US / Task: Epic cha phải không còn chờ duyệt / cần sửa / đã bỏ).
 * Góp ý: de-xuat | da-duyet chưa vào làm → can-sua. Bỏ: de-xuat | can-sua | da-duyet chưa vào làm → da-bo. Khôi phục: da-bo → de-xuat.
 */
export function reviewTransition(action: PlanReviewAction, f: ReviewItemFacts): ReviewResult {
  const { state } = f;
  if (state === null) return { error: HUMAN_ITEM };
  const notStartedApproved = state === "da-duyet" && !f.started;
  switch (action) {
    case "approve":
      if (state !== "de-xuat" && state !== "can-sua") return { error: `Việc đang “${PLAN_ITEM_STATE_TITLE[state]}” — không duyệt được` };
      if (!f.isEpic && isPlanItemHeld(f.parentState)) return { error: "Duyệt Epic chứa việc này trước" };
      return { to: "da-duyet" };
    case "changes":
      if (state === "de-xuat" || notStartedApproved) return { to: "can-sua" };
      return { error: state === "da-duyet" ? STARTED : `Việc đang “${PLAN_ITEM_STATE_TITLE[state]}” — không góp ý được` };
    case "drop":
      if (state === "de-xuat" || state === "can-sua" || notStartedApproved) return { to: "da-bo" };
      return { error: state === "da-duyet" ? STARTED : "Việc đã bỏ rồi" };
    case "restore":
      return state === "da-bo" ? { to: "de-xuat" } : { error: "Chỉ khôi phục được việc đã bỏ" };
  }
}

export interface BulkApproveItem extends ReviewItemFacts {
  id: string;
  /** Mã / tên việc — để báo lại việc bị bỏ qua. */
  label: string;
  /** Epic cha (US / Task) — Epic cùng được chọn và duyệt được thì US con duyệt được trong cùng lượt. */
  parentId: string | null;
}

export interface BulkApprovePlan {
  /** Id duyệt được, Epic trước rồi tới US / Task (theo thứ tự đã chọn). */
  approve: string[];
  skipped: { id: string; label: string; reason: string }[];
}

/** "Duyệt N việc đã chọn": từng việc áp luật riêng (reviewTransition), việc không hợp lệ bỏ qua và báo lại. Epic xét trước. */
export function partitionApprovals(items: readonly BulkApproveItem[]): BulkApprovePlan {
  const seen = new Set<string>();
  const unique = items.filter((i) => (seen.has(i.id) ? false : (seen.add(i.id), true)));
  const ordered = [...unique.filter((i) => i.isEpic), ...unique.filter((i) => !i.isEpic)];
  const approvedEpics = new Set<string>();
  const approve: string[] = [];
  const skipped: BulkApprovePlan["skipped"] = [];
  for (const i of ordered) {
    const parentState = i.parentId !== null && approvedEpics.has(i.parentId) ? "da-duyet" : i.parentState;
    const r = reviewTransition("approve", { ...i, parentState });
    if ("error" in r) {
      skipped.push({ id: i.id, label: i.label, reason: r.error });
      continue;
    }
    approve.push(i.id);
    if (i.isEpic) approvedEpics.add(i.id);
  }
  return { approve, skipped };
}

// ---------- Người sửa / giao việc chờ duyệt = duyệt (owner 2026-11-18) ----------

/**
 * Trường mà người duyệt sửa thì coi như bấm Duyệt: tiêu đề, mô tả / spec (description, specHtml), người làm, sprint, điểm, hạn chót, ước lượng, ưu tiên, loại,
 * trạng thái (kéo sang Đang làm / Xong).
 */
export const APPROVING_EDIT_FIELDS = [
  "title",
  "description",
  "specHtml",
  "assigneeId",
  "sprintId",
  "points",
  "deadline",
  "estimate",
  "priority",
  "typeId",
  "status",
] as const;

/** Ghi chú lịch sử khi sửa việc = duyệt. */
export const EDIT_APPROVAL_NOTE = "người sửa việc";

/** Giá trị để so sánh: rỗng (null / undefined / "") như nhau; ngày → ISO; còn lại → chuỗi. */
function comparable(value: unknown): string {
  if (value === null || value === undefined || value === "") return "";
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

/** Trường trong APPROVING_EDIT_FIELDS mà `patch` (undefined = không gửi) thật sự đổi so với `current`. */
export function approvingEditFields(current: Readonly<Record<string, unknown>>, patch: Readonly<Record<string, unknown>>): string[] {
  return APPROVING_EDIT_FIELDS.filter((f) => patch[f] !== undefined && comparable(patch[f]) !== comparable(current[f]));
}

export interface EditApprovalFacts {
  state: PlanItemState | null;
  isEpic: boolean;
  /** plan_state của Epic cha (US / Task); Epic → không dùng. */
  parentState: PlanItemState | null;
  /** Người sửa là người duyệt của dự án chứa việc (isPlanReviewer — người thật, PIC / admin). */
  canReview: boolean;
  /** Người sửa duyệt được Epic cha. */
  canReviewParent: boolean;
  /** Lần sửa đổi ít nhất 1 trường APPROVING_EDIT_FIELDS. */
  approvingEdit: boolean;
}

export interface EditApprovalPlan {
  approveItem: boolean;
  /** Duyệt luôn Epic cha (đang chờ duyệt / cần sửa) trước việc. */
  approveParent: boolean;
}

const NO_APPROVAL: EditApprovalPlan = { approveItem: false, approveParent: false };

/**
 * Người sửa / giao việc PO đề xuất (de-xuat / can-sua) = Duyệt, nếu người đó duyệt được (reviewTransition "approve"). US / Task trong Epic
 * còn chờ duyệt / cần sửa: duyệt cả Epic khi người sửa duyệt được Epic, không thì giữ nguyên plan_state (chỉ ghi phần sửa). Việc người tạo,
 * đã duyệt, đã bỏ (Khôi phục vẫn phải bấm), Epic cha đã bỏ → không đổi.
 */
export function editApproval(f: EditApprovalFacts): EditApprovalPlan {
  if (!f.approvingEdit || !f.canReview) return NO_APPROVAL;
  const approveParent = !f.isEpic && (f.parentState === "de-xuat" || f.parentState === "can-sua") && f.canReviewParent;
  const r = reviewTransition("approve", {
    state: f.state,
    started: false,
    isEpic: f.isEpic,
    parentState: approveParent ? "da-duyet" : f.parentState,
  });
  return "error" in r ? NO_APPROVAL : { approveItem: true, approveParent };
}

// ---------- Bot (Agent PO) ----------

/** Bot tạo Epic / US trong dự án → server tự gán de-xuat (bot không tự đặt da-duyet). Ngoài dự án → null. */
export function botCreatedPlanState(inProject: boolean): PlanItemState | null {
  return inProject ? "de-xuat" : null;
}

/**
 * plan_state sau khi bot sửa việc (PATCH / PUT description). `requested` = trường `planState` trong body (undefined = không gửi);
 * `byPlanner` = bot gọi là Agent lên plan của dự án chứa việc:
 * - không gửi: việc can-sua → de-xuat CHỈ khi Agent lên plan sửa (PO sửa xong, chờ duyệt lại; giữ ghi chú góp ý) — bot khác sửa (vd PM-AI
 *   ghi spec) thì giữ can-sua; còn lại giữ nguyên;
 * - "da-bo": chỉ cho việc de-xuat / can-sua (PO bỏ đề xuất của chính nó); việc đã duyệt / người tạo → lỗi;
 * - giá trị khác → lỗi (bot không bao giờ duyệt).
 */
export function botPlanStateAfterEdit(
  current: PlanItemState | null,
  requested: unknown,
  byPlanner: boolean,
): { to: PlanItemState | null } | { error: string } {
  if (requested === undefined) return { to: current === "can-sua" && byPlanner ? "de-xuat" : current };
  if (requested !== "da-bo") return { error: `Bot chỉ đặt "planState": "da-bo" (bỏ việc mình đề xuất) — duyệt là việc của người` };
  if (current === "de-xuat" || current === "can-sua") return { to: "da-bo" };
  if (current === null) return { error: "Việc người tạo — PO không bỏ được, chỉ góp ý bằng bình luận" };
  if (current === "da-duyet") return { error: "Việc đã duyệt — PO không bỏ được, bình luận đề xuất cho PIC" };
  return { error: "Việc đã bỏ rồi" };
}

// ---------- Việc vào / rời dự án ----------

export interface LeaveProjectFacts {
  state: PlanItemState | null;
  /** plan_state của Epic cha lúc rời (Epic → null). */
  parentState: PlanItemState | null;
  isEpic: boolean;
  /** Đã có nhãn ai:* khác "Cần người" (đã vào dây chuyền agent). */
  startedByAgent: boolean;
  status: string;
  /** Người làm hiện tại là bot. */
  assigneeIsBot: boolean;
}

export interface LeaveProjectEffect {
  /** plan_state về null + 1 dòng lịch sử (việc người tạo → false, không đụng). */
  release: boolean;
  /** Bỏ trống người làm (đang là bot) để không bot nào tự chạy — người muốn làm thì giao lại. */
  clearAssignee: boolean;
}

/**
 * Việc rời dự án — MỘT luật cho mọi đường (bỏ Epic khỏi dự án, chuyển việc sang Epic ngoài dự án, xoá dự án, xoá Epic cha): việc PO đề
 * xuất thôi là đề xuất của dự án (plan_state → null, kể cả đã duyệt / đã bỏ — không còn trang nào để duyệt / khôi phục). Riêng việc ĐANG
 * BỊ GIỮ (chờ duyệt / cần sửa / đã bỏ, hoặc đã duyệt nhưng Epic cha như vậy — isHeldByPlan) mà chưa ai làm (chưa có nhãn dây chuyền, còn
 * TO DO) và đang giao bot → bỏ trống người làm: rời dự án không bao giờ làm bot tự chạy việc chưa duyệt. Epic không ai nhận làm → giữ.
 */
export function leaveProjectEffect(f: LeaveProjectFacts): LeaveProjectEffect {
  if (f.state === null) return { release: false, clearAssignee: false };
  const held = isHeldByPlan({ planState: f.state, parentPlanState: f.parentState });
  const notStarted = !f.startedByAgent && f.status === TODO;
  return { release: true, clearAssignee: held && !f.isEpic && notStarted && f.assigneeIsBot };
}

/** Câu thêm vào hộp xác nhận bỏ Epic khỏi dự án / xoá dự án / xoá Epic khi bên trong còn việc PO đề xuất chưa duyệt. */
export const LEAVE_PROJECT_NOTE =
  "Việc PO đề xuất chưa duyệt (hoặc đã bỏ) sẽ thành việc thường, không còn chờ duyệt. Việc nào đang giao cho Agent mà chưa bắt đầu sẽ bỏ trống người làm để Agent không tự chạy — muốn làm thì giao lại.";

export interface ParentChangeFacts {
  state: PlanItemState | null;
  /** Người đổi là bot (route agent — kể cả bot ADMIN). */
  isBot: boolean;
  /** Dự án của Epic cha cũ / mới (null = cha không thuộc dự án nào / không có cha). */
  fromProjectId: string | null;
  toProjectId: string | null;
  /** Mục Discovery: dự án người đã chọn lúc quyết "Làm ngay" — đưa vào đúng dự án đó là adopt (người đã quyết, không qua duyệt). */
  discoveryProjectId: string | null;
}

/**
 * plan_state khi việc đổi cha (updateWorkItem): bot chuyển việc người tạo (null) VÀO Epic của 1 dự án khác dự án cũ → de-xuat (không lách
 * duyệt bằng cách tạo ngoài dự án rồi chuyển vào), trừ adopt; việc PO đề xuất chuyển RA khỏi mọi dự án → null (ghi bằng luật rời dự án —
 * leaveProjectEffect). Còn lại giữ nguyên.
 */
export function planStateOnParentChange(f: ParentChangeFacts): PlanItemState | null {
  if (f.toProjectId === null) return f.fromProjectId !== null ? null : f.state;
  const joins = f.state === null && f.isBot && f.toProjectId !== f.fromProjectId && f.discoveryProjectId !== f.toProjectId;
  return joins ? "de-xuat" : f.state;
}

/** Dự án cần Agent PO làm tiếp (pending `plan`): plan chưa lên / dự án bị nhờ sửa (như cũ), cộng dự án có ≥ 1 việc can-sua. */
export function planNeedsAgentWork(status: PlanStatus | null, needsChangesItems: number): boolean {
  return planNeedsAgent(status) || needsChangesItems > 0;
}
