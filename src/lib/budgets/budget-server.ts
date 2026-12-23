import "server-only";
import { db } from "@/lib/db";
import { isId } from "@/lib/ids";
import type { AuthSession } from "@/lib/require-auth";
import { viewerCanSeeMoney } from "@/lib/crm/customer-money";
import { brandBudgetSheet, type BudgetSheet } from "@/lib/crm/brand-page-model";
import {
  BUDGET_MSG,
  budgetActorOf,
  budgetBadRequest,
  budgetCan,
  budgetDto,
  budgetForbidden,
  budgetNotFound,
  parseLimitBody,
  parsePlanBody,
  parseSpendBody,
  planDto,
  seesBudgetNumbers,
  spendDto,
  type BudgetAction,
  type BudgetActor,
  type BudgetCustomerFacts,
  type Parsed,
} from "@/lib/budgets/budget-model";
import {
  approveBudget,
  approvePlan,
  createPlan,
  createSpendRequest,
  listBrandPlans,
  returnBudgetToDraft,
  returnPlanToDraft,
  updateBudgetLimit,
  type PlanWithBudgets,
} from "@/lib/budgets/budget-store";

// OGS-178 — lớp máy chủ của Ngân sách và yêu cầu chi: kiểm quyền theo vai trò (budget-model.ts budgetCan, nhóm vai trò + team khách OGS-174
// trong session.user.workScope — team = crm_customer.team_id của khách sở hữu Nhãn), đọc thân yêu cầu, gọi kho ghi (budget-store.ts).
// Dùng cho API /api/v1 (brands/[id]/budget, brands/[id]/plans, plans/[id]/approve, budgets/[id], budgets/[id]/approve,
// budgets/[id]/spend-requests). Server-only, KHÔNG "use server". Quyền kiểm TRƯỚC khi ghi: 403 → không có dòng nào.

/** Nhóm vai trò của người gọi; bot (enum SYSTEM) không tính là CEO — chỉ xem. */
const actorOf = (session: AuthSession): BudgetActor =>
  budgetActorOf(session.user.id, session.user.workScope, session.user.role === "SYSTEM");

const CUSTOMER_SELECT = { select: { ownerId: true, teamId: true } } as const;

function assertCan(actor: BudgetActor, customer: BudgetCustomerFacts, action: BudgetAction): void {
  if (!budgetCan(actor, customer, action)) throw budgetForbidden();
}

function value<T>(parsed: Parsed<T>): T {
  if ("error" in parsed) throw budgetBadRequest(parsed.error);
  return parsed.value;
}

async function brandOrThrow(brandId: unknown) {
  const brand = isId(brandId)
    ? await db.customerBrand.findUnique({ where: { id: brandId }, select: { id: true, name: true, customerId: true, customer: CUSTOMER_SELECT } })
    : null;
  if (!brand) throw budgetNotFound(BUDGET_MSG.brandNotFound);
  return brand;
}

async function planCustomerOrThrow(planId: unknown): Promise<{ id: string; customer: BudgetCustomerFacts }> {
  const row = isId(planId)
    ? await db.budgetPlan.findUnique({ where: { id: planId }, select: { id: true, brand: { select: { customer: CUSTOMER_SELECT } } } })
    : null;
  if (!row) throw budgetNotFound(BUDGET_MSG.planNotFound);
  return { id: row.id, customer: row.brand.customer };
}

async function budgetCustomerOrThrow(budgetId: unknown): Promise<{ id: string; customer: BudgetCustomerFacts }> {
  const row = isId(budgetId)
    ? await db.budget.findUnique({ where: { id: budgetId }, select: { id: true, plan: { select: { brand: { select: { customer: CUSTOMER_SELECT } } } } } })
    : null;
  if (!row) throw budgetNotFound();
  return { id: row.id, customer: row.plan.brand.customer };
}

/** Kế hoạch + ngân sách cho người gọi: CEO / Finance đủ số; Manager chỉ Hạn mức (bước tạo / duyệt). */
const planView = (p: PlanWithBudgets, full: boolean) => ({ ...planDto(p.plan), budgets: p.budgets.map((b) => budgetDto(b, full)) });

// ---------- Đọc ----------

/** GET /brands/:id/budget — CEO, Finance (chỉ xem). Manager, Staff → 403. Kế hoạch theo kỳ (mới nhất trước) + ngân sách có Còn được dùng. */
export async function brandBudgetFor(session: AuthSession, brandId: unknown) {
  const actor = actorOf(session);
  const brand = await brandOrThrow(brandId);
  assertCan(actor, brand.customer, "view-report");
  const plans = await listBrandPlans(db, brand.id);
  return { brand: { id: brand.id, name: brand.name, client_id: brand.customerId }, plans: plans.map((p) => planView(p, true)) };
}

// ---------- Ghi ----------

/** POST /brands/:id/plans { period, budgets: [{ project_id, amount_limit }] } — CEO, Manager với khách thuộc team mình. */
export async function createPlanFor(session: AuthSession, brandId: unknown, body: Record<string, unknown>) {
  const actor = actorOf(session);
  const brand = await brandOrThrow(brandId);
  assertCan(actor, brand.customer, "edit");
  const input = value(parsePlanBody(body));
  const created = await createPlan(db, { brandId: brand.id, plan: input, userId: actor.userId });
  return planView(created, seesBudgetNumbers(actor));
}

/** POST /plans/:id/approve — Manager trong team: Nháp → Đã trình; CEO: → Đã duyệt. Finance / Staff → 403. */
export async function approvePlanFor(session: AuthSession, planId: unknown) {
  const actor = actorOf(session);
  const plan = await planCustomerOrThrow(planId);
  const moved = await approvePlan(db, { planId: plan.id, actor, customer: plan.customer });
  return planView(moved, seesBudgetNumbers(actor));
}

/** POST /budgets/:id/approve — như kế hoạch; ngân sách lên Đã duyệt khi kế hoạch chưa Đã duyệt → 422. */
export async function approveBudgetFor(session: AuthSession, budgetId: unknown) {
  const actor = actorOf(session);
  const budget = await budgetCustomerOrThrow(budgetId);
  const moved = await approveBudget(db, { budgetId: budget.id, actor, customer: budget.customer });
  return budgetDto(moved, seesBudgetNumbers(actor));
}

/**
 * Trả sửa (OGS-179 — nút "Chờ tôi duyệt"): chỉ người duyệt cuối (CEO — budgetCan "final-approve"), Đã trình → Nháp, lý do vào audit_log.
 * Trả về người đã trình (để báo) + khách của Nhãn.
 */
export async function returnPlanFor(session: AuthSession, planId: unknown, reason: string, action: string) {
  const actor = actorOf(session);
  const plan = await planCustomerOrThrow(planId);
  assertCan(actor, plan.customer, "final-approve");
  const before = await db.budgetPlan.findUnique({ where: { id: plan.id }, select: { submittedById: true, createdById: true } });
  const moved = await returnPlanToDraft(db, { planId: plan.id, userId: actor.userId, reason, action });
  return { plan: planView(moved, seesBudgetNumbers(actor)), notifyUserId: before?.submittedById ?? before?.createdById ?? null };
}

export async function returnBudgetFor(session: AuthSession, budgetId: unknown, reason: string, action: string) {
  const actor = actorOf(session);
  const budget = await budgetCustomerOrThrow(budgetId);
  assertCan(actor, budget.customer, "final-approve");
  const before = await db.budget.findUnique({ where: { id: budget.id }, select: { submittedById: true, plan: { select: { createdById: true } } } });
  const moved = await returnBudgetToDraft(db, { budgetId: budget.id, userId: actor.userId, reason, action });
  return { budget: budgetDto(moved, seesBudgetNumbers(actor)), notifyUserId: before?.submittedById ?? before?.plan.createdById ?? null };
}

/** PATCH /budgets/:id { amount_limit } — CEO, Manager trong team. Đổi số → về Nháp; thấp hơn Đã cam kết + Đã dùng → 422. */
export async function updateBudgetLimitFor(session: AuthSession, budgetId: unknown, body: Record<string, unknown>) {
  const actor = actorOf(session);
  const budget = await budgetCustomerOrThrow(budgetId);
  assertCan(actor, budget.customer, "edit");
  const { amountLimit } = value(parseLimitBody(body));
  const updated = await updateBudgetLimit(db, { budgetId: budget.id, amountLimit });
  return budgetDto(updated, seesBudgetNumbers(actor));
}

/**
 * POST /budgets/:id/spend-requests { item, amount } — CEO; Manager / Staff khi khách của Nhãn thuộc team mình. Ngoài phạm vi / Finance → 403,
 * không ghi. Số tiền sai → 400, không ghi. Kết quả: CEO đủ số; Manager / Staff chỉ id + result.
 */
export async function createSpendRequestFor(session: AuthSession, budgetId: unknown, body: Record<string, unknown>) {
  const actor = actorOf(session);
  const budget = await budgetCustomerOrThrow(budgetId);
  assertCan(actor, budget.customer, "spend");
  const { item, amount } = value(parseSpendBody(body));
  const out = await createSpendRequest(db, { budgetId: budget.id, item, amount, userId: actor.userId });
  return spendDto(out.request, out.budget, seesBudgetNumbers(actor));
}

// ---------- Trang Nhãn — tab Kế hoạch & ngân sách (OGS-211) ----------

export interface BrandBudgetView extends BudgetSheet {
  /** Người xem duyệt cuối được (CEO) → nút "CEO duyệt kế hoạch" / "CEO duyệt ngân sách". */
  canApprove: boolean;
}

/**
 * Bảng "Cửa 2" của tab Kế hoạch & ngân sách: ai xem được Nhãn đều thấy hồ sơ (Kế hoạch triển khai tháng, Ngân sách tháng) + kỳ + trạng thái.
 * Số tiền (cột Số tiền, 4 ô Hạn mức / Đã dùng / Đã cam kết / Còn được dùng) chỉ khi có quyền tiền OGS-170 (money.collected.view) — không có
 * thì cắt ngay ở đây (brandBudgetSheet), dữ liệu gửi xuống trình duyệt không có số. Nơi gọi (trang Nhãn) đã kiểm quyền xem khách + Nhãn.
 */
export async function brandBudgetViewFor(session: AuthSession, brandId: string): Promise<BrandBudgetView> {
  const actor = actorOf(session);
  const brand = await brandOrThrow(brandId);
  const [plans, seeMoney] = await Promise.all([listBrandPlans(db, brand.id), viewerCanSeeMoney(session.user.id)]);
  const projectIds = [...new Set(plans.flatMap((p) => p.budgets.map((b) => b.projectId)))];
  const projects = projectIds.length
    ? await db.spaceProject.findMany({ where: { id: { in: projectIds } }, select: { id: true, projectCode: true, name: true } })
    : [];
  const byId = new Map(projects.map((p) => [p.id, { code: p.projectCode, name: p.name }]));
  const sheet = brandBudgetSheet(
    plans.map((p) => ({ plan: p.plan, budgets: p.budgets.map((b) => ({ ...b, project: byId.get(b.projectId) ?? null })) })),
    seeMoney,
  );
  return { ...sheet, canApprove: budgetCan(actor, brand.customer, "final-approve") };
}

/** Nút "CEO duyệt kế hoạch" (trang Nhãn): chỉ người duyệt cuối — Manager gọi thẳng cũng bị 403 (không thành bước trình). */
export async function ceoApprovePlanFor(session: AuthSession, planId: unknown): Promise<void> {
  const actor = actorOf(session);
  const plan = await planCustomerOrThrow(planId);
  assertCan(actor, plan.customer, "final-approve");
  await approvePlan(db, { planId: plan.id, actor, customer: plan.customer });
}

/** Nút "CEO duyệt ngân sách" (trang Nhãn): chỉ người duyệt cuối; kế hoạch chưa Đã duyệt → 422 (approveStep). */
export async function ceoApproveBudgetFor(session: AuthSession, budgetId: unknown): Promise<void> {
  const actor = actorOf(session);
  const budget = await budgetCustomerOrThrow(budgetId);
  assertCan(actor, budget.customer, "final-approve");
  await approveBudget(db, { budgetId: budget.id, actor, customer: budget.customer });
}
