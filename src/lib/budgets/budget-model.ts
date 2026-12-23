// OGS-178 — Ngân sách và yêu cầu chi (V6.3 P1 · 13). Luật THUẦN (không import db) dùng chung cho API /api/v1 (brands/[id]/budget,
// brands/[id]/plans, plans/[id]/approve, budgets/[id], budgets/[id]/approve, budgets/[id]/spend-requests), kho ghi và test.
//
// Kế hoạch (budget_plans) = gói chi của 1 Nhãn khách trong 1 kỳ (YYYY-MM), gồm nhiều ngân sách (budgets), mỗi ngân sách gắn 1 dự án PRJ.
// Trạng thái chung: Nháp → (Manager trong nhóm duyệt để trình) Đã trình → (CEO duyệt) Đã duyệt; CEO duyệt thẳng từ Nháp được.
// Ngân sách chỉ lên Đã duyệt khi kế hoạch đã Đã duyệt (chưa → 422). Sửa Hạn mức ngân sách → về Nháp, duyệt lại 2 cấp.
//
// Yêu cầu chi: hệ thống tự ra 1 trong 3 kết quả — Được chi (cộng vào Đã cam kết), Bị chặn (ngân sách hoặc kế hoạch chưa duyệt),
// Vượt hạn mức – trình lại (số xin > Còn được dùng). Mọi kết quả đều ghi 1 dòng spend_requests; chỉ Được chi mới trừ tiền.
// Còn được dùng = Hạn mức − Đã cam kết − Đã dùng (Đã dùng = 0 tới khi có bước ghi chi thật).

import { ActionError } from "@/lib/action-error";
import type { WorkViewScope } from "@/lib/tasks/work-view-model";

// ---------- Trạng thái ----------

export const BUDGET_STATUSES = ["DRAFT", "SUBMITTED", "APPROVED"] as const;
export type BudgetStatusValue = (typeof BUDGET_STATUSES)[number];

/** Tên trạng thái (API trả kèm `status_label`). Dùng chung cho kế hoạch và ngân sách. */
export const BUDGET_STATUS_LABEL: Record<BudgetStatusValue, string> = {
  DRAFT: "Nháp",
  SUBMITTED: "Đã trình",
  APPROVED: "Đã duyệt",
};

export const SPEND_RESULTS = ["APPROVED", "BLOCKED", "OVER_LIMIT"] as const;
export type SpendResultValue = (typeof SPEND_RESULTS)[number];

export const SPEND_RESULT_LABEL: Record<SpendResultValue, string> = {
  APPROVED: "Được chi",
  BLOCKED: "Bị chặn",
  OVER_LIMIT: "Vượt hạn mức – trình lại",
};

// ---------- Tiền ----------

export interface BudgetMoney {
  amountLimit: number;
  committed: number;
  used: number;
}

/** Còn được dùng = Hạn mức − Đã cam kết − Đã dùng. */
export const budgetRemaining = (b: BudgetMoney): number => b.amountLimit - b.committed - b.used;

export interface SpendFacts extends BudgetMoney {
  budgetStatus: BudgetStatusValue;
  planStatus: BudgetStatusValue;
}

export interface SpendDecision {
  result: SpendResultValue;
  /** Đã cam kết sau yêu cầu (chỉ Được chi mới đổi). */
  committedAfter: number;
}

/**
 * Ra kết quả yêu cầu chi (spec mục 4, 9). Gọi SAU khi đã khoá dòng ngân sách (SELECT … FOR UPDATE) và đọc lại số mới nhất.
 * `amount` đã kiểm là số nguyên dương (parseSpendAmount).
 */
export function decideSpend(facts: SpendFacts, amount: number): SpendDecision {
  if (facts.budgetStatus !== "APPROVED" || facts.planStatus !== "APPROVED") {
    return { result: "BLOCKED", committedAfter: facts.committed };
  }
  if (amount > budgetRemaining(facts)) return { result: "OVER_LIMIT", committedAfter: facts.committed };
  return { result: "APPROVED", committedAfter: facts.committed + amount };
}

/** Hạn mức mới hợp lệ với số đã cam kết / đã dùng (không được thấp hơn committed + used → 422). */
export const limitCoversSpent = (newLimit: number, b: Pick<BudgetMoney, "committed" | "used">): boolean => newLimit >= b.committed + b.used;

// ---------- Người gọi ----------

/** Nhóm vai trò của người gọi (OGS-174) + team khách của họ. */
export interface BudgetActor {
  userId: string;
  /** Vai trò ceo + Quản trị (không tính bot). */
  ceo: boolean;
  finance: boolean;
  manager: boolean;
  staff: boolean;
  /** Team dùng cho khách (Manager: team mình quản lý + team mình; Staff: team mình — workViewScopeOf). */
  clientTeamIds: readonly string[];
}

/**
 * Từ phạm vi xem đã gắn vào session (session.user.workScope): "all" = CEO / Quản trị. Tài khoản bot (enum SYSTEM — phạm vi "all") không
 * tính là CEO: chỉ xem như Finance, không duyệt / không gửi yêu cầu chi.
 */
export function budgetActorOf(userId: string, scope: WorkViewScope, isBot = false): BudgetActor {
  if (isBot) return { userId, ceo: false, finance: true, manager: false, staff: false, clientTeamIds: [] };
  if (scope.kind === "all") return { userId, ceo: true, finance: false, manager: false, staff: false, clientTeamIds: [] };
  return {
    userId,
    ceo: false,
    finance: scope.groups.includes("finance"),
    manager: scope.groups.includes("manager"),
    staff: scope.groups.includes("staff"),
    clientTeamIds: scope.clientTeamIds,
  };
}

/** Khách sở hữu Nhãn: người phụ trách + team phụ trách của khách (crm_customer.team_id — bảng teams, OGS-174). */
export interface BudgetCustomerFacts {
  ownerId: string | null;
  teamId: string | null;
}

/** Khách thuộc team của người gọi (hoặc người gọi phụ trách khách) — cùng luật canOpenCustomer. */
export function isBudgetCustomerInTeam(actor: BudgetActor, customer: BudgetCustomerFacts): boolean {
  if (customer.ownerId && customer.ownerId === actor.userId) return true;
  return customer.teamId !== null && actor.clientTeamIds.includes(customer.teamId);
}

export type BudgetAction =
  /** GET /brands/:id/budget — báo cáo ngân sách đủ số. */
  | "view-report"
  /** Tạo / sửa kế hoạch, ngân sách. */
  | "edit"
  /** Duyệt để trình (DRAFT → SUBMITTED). */
  | "submit"
  /** Duyệt cuối (→ APPROVED). */
  | "final-approve"
  /** Gửi yêu cầu chi. */
  | "spend";

/** Người gọi được làm `action` với ngân sách của khách này không (spec mục 8). Finance chỉ xem. */
export function budgetCan(actor: BudgetActor, customer: BudgetCustomerFacts, action: BudgetAction): boolean {
  if (actor.ceo) return true;
  const inTeam = isBudgetCustomerInTeam(actor, customer);
  switch (action) {
    case "view-report":
      return actor.finance;
    case "edit":
    case "submit":
      return actor.manager && inTeam;
    case "final-approve":
      return false;
    case "spend":
      return (actor.manager || actor.staff) && inTeam;
  }
}

/** Người gọi thấy đủ số (Đã cam kết, Đã dùng, Còn được dùng) không: CEO, Finance. */
export const seesBudgetNumbers = (actor: BudgetActor): boolean => actor.ceo || actor.finance;

// ---------- Duyệt ----------

export type ApproveOutcome = { to: BudgetStatusValue } | { error: BudgetError };

/**
 * Bấm Duyệt (POST /plans/:id/approve, /budgets/:id/approve). CEO → Đã duyệt (từ Nháp hoặc Đã trình). Manager trong nhóm → Đã trình
 * (chỉ từ Nháp; duyệt lần nữa → 403). Ngân sách lên Đã duyệt khi kế hoạch chưa Đã duyệt → 422. `planStatus` = null khi duyệt kế hoạch.
 */
export function approveStep(
  actor: BudgetActor,
  customer: BudgetCustomerFacts,
  status: BudgetStatusValue,
  planStatus: BudgetStatusValue | null,
): ApproveOutcome {
  if (actor.ceo) {
    if (status === "APPROVED") return { error: budgetConflict(budgetWrongStatusMessage(status)) };
    if (planStatus !== null && planStatus !== "APPROVED") return { error: budgetUnprocessable(BUDGET_MSG.planNotApproved) };
    return { to: "APPROVED" };
  }
  if (!budgetCan(actor, customer, "submit") || status !== "DRAFT") return { error: budgetForbidden() };
  return { to: "SUBMITTED" };
}

/** Sửa Hạn mức: khác số cũ → về Nháp (duyệt lại 2 cấp); trùng số cũ → giữ trạng thái. */
export const statusAfterLimitEdit = (status: BudgetStatusValue, oldLimit: number, newLimit: number): BudgetStatusValue =>
  oldLimit === newLimit ? status : "DRAFT";

// ---------- Câu báo + mã HTTP ----------

/** Lỗi nghiệp vụ ngân sách có mã HTTP riêng (khung /api/v1 đọc `httpStatus`). */
export class BudgetError extends ActionError {
  constructor(
    message: string,
    readonly httpStatus: number,
  ) {
    super(message);
  }
}

export const BUDGET_MSG = {
  brandNotFound: "Không tìm thấy nhãn của khách",
  planNotFound: "Không tìm thấy kế hoạch ngân sách",
  budgetNotFound: "Không tìm thấy ngân sách",
  projectNotFound: "Dự án {project} không tồn tại — chọn dự án PRJ khác",
  forbidden: "Bạn không có quyền làm thao tác này với ngân sách của khách này",
  wrongStatus: "Ngân sách đang ở trạng thái “{status}” — không duyệt được nữa, tải lại trang",
  planNotApproved: "Kế hoạch của ngân sách này chưa được CEO duyệt — duyệt kế hoạch trước",
  planExists: "Nhãn này đã có kế hoạch cho kỳ {period}",
  projectDuplicate: "Một dự án chỉ có 1 ngân sách trong kế hoạch",
  periodInvalid: "Kỳ phải theo dạng YYYY-MM (vd 2026-12)",
  amountInvalid: "Số tiền phải là số nguyên dương (VND)",
  limitInvalid: "Hạn mức phải là số nguyên dương (VND)",
  limitBelowSpent: "Hạn mức mới thấp hơn số đã cam kết và đã dùng ({spent}) — không lưu",
  itemRequired: "Nhập khoản chi",
  itemTooLong: "Khoản chi tối đa 500 ký tự",
  budgetsRequired: "Kế hoạch cần ít nhất 1 ngân sách",
  budgetsTooMany: "Kế hoạch tối đa 200 ngân sách",
  projectRequired: "Mỗi ngân sách phải chọn 1 dự án",
} as const;

export const budgetWrongStatusMessage = (status: BudgetStatusValue): string => BUDGET_MSG.wrongStatus.replace("{status}", BUDGET_STATUS_LABEL[status]);
export const budgetLimitBelowSpentMessage = (spent: number): string => BUDGET_MSG.limitBelowSpent.replace("{spent}", formatVnd(spent));

export const budgetNotFound = (message: string = BUDGET_MSG.budgetNotFound) => new BudgetError(message, 404);
export const budgetForbidden = () => new BudgetError(BUDGET_MSG.forbidden, 403);
export const budgetConflict = (message: string) => new BudgetError(message, 409);
export const budgetUnprocessable = (message: string) => new BudgetError(message, 422);
export const budgetBadRequest = (message: string) => new BudgetError(message, 400);

export const formatVnd = (n: number): string => `${n.toLocaleString("vi-VN")} ₫`;

// ---------- Đọc thân yêu cầu (snake_case, như /api/v1/tasks) ----------

export type Parsed<T> = { value: T } | { error: string };

const ITEM_MAX = 500;
const PLAN_BUDGETS_MAX = 200;

/** Số tiền VND: số nguyên dương an toàn (JSON number). Chuỗi, số lẻ, ≤ 0 → lỗi (400, không ghi). */
export function parseVnd(v: unknown, message: string): Parsed<number> {
  if (typeof v !== "number" || !Number.isSafeInteger(v) || v <= 0) return { error: message };
  return { value: v };
}

/** Kỳ YYYY-MM, tháng 01–12. */
export function parsePeriod(v: unknown): Parsed<string> {
  if (typeof v !== "string") return { error: BUDGET_MSG.periodInvalid };
  const s = v.trim();
  const m = /^(\d{4})-(\d{2})$/.exec(s);
  if (!m || Number(m[1]) < 2000 || Number(m[2]) < 1 || Number(m[2]) > 12) return { error: BUDGET_MSG.periodInvalid };
  return { value: s };
}

/** Thân POST /budgets/:id/spend-requests: `{ item, amount }`. */
export function parseSpendBody(body: Record<string, unknown>): Parsed<{ item: string; amount: number }> {
  const item = typeof body.item === "string" ? body.item.trim() : "";
  if (!item) return { error: BUDGET_MSG.itemRequired };
  if (item.length > ITEM_MAX) return { error: BUDGET_MSG.itemTooLong };
  const amount = parseVnd(body.amount, BUDGET_MSG.amountInvalid);
  if ("error" in amount) return amount;
  return { value: { item, amount: amount.value } };
}

/** Thân PATCH /budgets/:id: `{ amount_limit }`. */
export function parseLimitBody(body: Record<string, unknown>): Parsed<{ amountLimit: number }> {
  const limit = parseVnd(body.amount_limit, BUDGET_MSG.limitInvalid);
  if ("error" in limit) return limit;
  return { value: { amountLimit: limit.value } };
}

export interface PlanInput {
  period: string;
  budgets: { projectId: string; amountLimit: number }[];
}

/** Thân POST /brands/:id/plans: `{ period, budgets: [{ project_id, amount_limit }] }`. */
export function parsePlanBody(body: Record<string, unknown>): Parsed<PlanInput> {
  const period = parsePeriod(body.period);
  if ("error" in period) return period;
  if (!Array.isArray(body.budgets) || body.budgets.length === 0) return { error: BUDGET_MSG.budgetsRequired };
  if (body.budgets.length > PLAN_BUDGETS_MAX) return { error: BUDGET_MSG.budgetsTooMany };
  const budgets: PlanInput["budgets"] = [];
  const seen = new Set<string>();
  for (const raw of body.budgets) {
    const row = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
    const projectId = typeof row.project_id === "string" ? row.project_id.trim() : "";
    if (!projectId) return { error: BUDGET_MSG.projectRequired };
    if (seen.has(projectId)) return { error: BUDGET_MSG.projectDuplicate };
    seen.add(projectId);
    const limit = parseVnd(row.amount_limit, BUDGET_MSG.limitInvalid);
    if ("error" in limit) return limit;
    budgets.push({ projectId, amountLimit: limit.value });
  }
  return { value: { period: period.value, budgets } };
}

// ---------- Dữ liệu trả về ----------

export interface BudgetRow extends BudgetMoney {
  id: string;
  planId: string;
  brandId: string;
  projectId: string;
  period: string;
  status: BudgetStatusValue;
  submittedById: string | null;
  submittedAt: Date | null;
  approvedById: string | null;
  approvedAt: Date | null;
}

export interface PlanRow {
  id: string;
  brandId: string;
  period: string;
  status: BudgetStatusValue;
  createdById: string;
  submittedById: string | null;
  submittedAt: Date | null;
  approvedById: string | null;
  approvedAt: Date | null;
}

const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);

/**
 * Ngân sách cho người gọi: CEO / Finance thấy đủ số; Manager (ở bước tạo / sửa / duyệt) chỉ thấy Hạn mức — không có Đã cam kết,
 * Đã dùng, Còn được dùng (spec mục 8).
 */
export function budgetDto(b: BudgetRow, full: boolean) {
  const base = {
    id: b.id,
    plan_id: b.planId,
    brand_id: b.brandId,
    project_id: b.projectId,
    period: b.period,
    status: b.status,
    status_label: BUDGET_STATUS_LABEL[b.status],
    amount_limit: b.amountLimit,
    submitted_by: b.submittedById,
    submitted_at: iso(b.submittedAt),
    approved_by: b.approvedById,
    approved_at: iso(b.approvedAt),
  };
  if (!full) return base;
  return { ...base, committed: b.committed, used: b.used, remaining: budgetRemaining(b) };
}

export function planDto(p: PlanRow) {
  return {
    id: p.id,
    brand_id: p.brandId,
    period: p.period,
    status: p.status,
    status_label: BUDGET_STATUS_LABEL[p.status],
    created_by: p.createdById,
    submitted_by: p.submittedById,
    submitted_at: iso(p.submittedAt),
    approved_by: p.approvedById,
    approved_at: iso(p.approvedAt),
  };
}

export interface SpendRow {
  id: string;
  budgetId: string;
  item: string;
  amount: number;
  result: SpendResultValue;
  requestedById: string;
  decidedAt: Date;
}

/** Kết quả yêu cầu chi: CEO / Finance đủ số; Manager / Staff chỉ `id` + `result` (spec mục 8). */
export function spendDto(s: SpendRow, budgetAfter: BudgetMoney, full: boolean) {
  const base = { id: s.id, result: s.result, result_label: SPEND_RESULT_LABEL[s.result] };
  if (!full) return base;
  return {
    ...base,
    budget_id: s.budgetId,
    item: s.item,
    amount: s.amount,
    requested_by: s.requestedById,
    decided_at: s.decidedAt.toISOString(),
    amount_limit: budgetAfter.amountLimit,
    committed: budgetAfter.committed,
    used: budgetAfter.used,
    remaining: budgetRemaining(budgetAfter),
  };
}
