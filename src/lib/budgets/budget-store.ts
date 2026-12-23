import { Prisma, type PrismaClient } from "@prisma/client";
import {
  BUDGET_MSG,
  approveStep,
  budgetConflict,
  budgetLimitBelowSpentMessage,
  budgetNotFound,
  budgetUnprocessable,
  budgetWrongStatusMessage,
  decideSpend,
  limitCoversSpent,
  statusAfterLimitEdit,
  type BudgetActor,
  type BudgetCustomerFacts,
  type BudgetMoney,
  type BudgetRow,
  type BudgetStatusValue,
  type PlanInput,
  type PlanRow,
  type SpendResultValue,
  type SpendRow,
} from "@/lib/budgets/budget-model";
import { endedNoBudgetMessage, isProjectEnded } from "@/lib/projects/client-project-model";

// OGS-178 — kho ghi Ngân sách và yêu cầu chi: mọi lần ghi bảng budget_plans / budgets / spend_requests đi qua đây. Nhận PrismaClient từ
// nơi gọi (máy chủ: db chung; test DB: client riêng) → KHÔNG "server-only", không import @/lib/db. Quyền "được gọi không" kiểm ở nơi gọi
// (budget-server.ts); bước duyệt nào (Đã trình / Đã duyệt) do approveStep quyết theo trạng thái đọc trong giao dịch. Luật thuần: budget-model.ts.
//
// Chống ghi đè khi gọi song song:
//  - Yêu cầu chi + sửa Hạn mức: khoá dòng ngân sách (SELECT … FOR UPDATE) rồi đọc lại số mới nhất trong CÙNG giao dịch → 2 yêu cầu chi cùng
//    lúc chạy lần lượt, yêu cầu sau thấy Đã cam kết mới. CHECK committed + used <= amount_limit (file SQL) là lớp chặn cuối.
//  - Bước duyệt: UPDATE … WHERE status = <trạng thái cũ> (0 dòng → 409).

type Tx = Prisma.TransactionClient;
export type BudgetDb = PrismaClient;

/** Giao dịch có khoá dòng: chờ khoá tối đa vài giây (2 yêu cầu chi cùng lúc), không treo mãi. */
const TX_OPTIONS = { maxWait: 10_000, timeout: 20_000 } as const;

const isUniqueViolation = (err: unknown) => err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";

const PLAN_SELECT = {
  id: true,
  brandId: true,
  period: true,
  status: true,
  createdById: true,
  submittedById: true,
  submittedAt: true,
  approvedById: true,
  approvedAt: true,
} as const;

const BUDGET_SELECT = {
  id: true,
  planId: true,
  brandId: true,
  projectId: true,
  period: true,
  amountLimit: true,
  committed: true,
  used: true,
  status: true,
  submittedById: true,
  submittedAt: true,
  approvedById: true,
  approvedAt: true,
} as const;

type PlanDbRow = Prisma.BudgetPlanGetPayload<{ select: typeof PLAN_SELECT }>;
type BudgetDbRow = Prisma.BudgetGetPayload<{ select: typeof BUDGET_SELECT }>;

const toPlan = (p: PlanDbRow): PlanRow => ({ ...p, status: p.status as BudgetStatusValue });
const toBudget = (b: BudgetDbRow): BudgetRow => ({
  ...b,
  status: b.status as BudgetStatusValue,
  amountLimit: Number(b.amountLimit),
  committed: Number(b.committed),
  used: Number(b.used),
});

// ---------- Đọc ----------

export interface PlanWithBudgets {
  plan: PlanRow;
  budgets: BudgetRow[];
}

/** Kế hoạch (kỳ mới nhất trước) + ngân sách của 1 nhãn. */
export async function listBrandPlans(db: BudgetDb, brandId: string): Promise<PlanWithBudgets[]> {
  const plans = await db.budgetPlan.findMany({
    where: { brandId },
    select: { ...PLAN_SELECT, budgets: { select: BUDGET_SELECT, orderBy: { createdAt: "asc" } } },
    orderBy: { period: "desc" },
  });
  return plans.map(({ budgets, ...p }) => ({ plan: toPlan(p), budgets: budgets.map(toBudget) }));
}

export async function getPlan(db: BudgetDb | Tx, planId: string): Promise<PlanWithBudgets | null> {
  const row = await db.budgetPlan.findUnique({
    where: { id: planId },
    select: { ...PLAN_SELECT, budgets: { select: BUDGET_SELECT, orderBy: { createdAt: "asc" } } },
  });
  if (!row) return null;
  const { budgets, ...p } = row;
  return { plan: toPlan(p), budgets: budgets.map(toBudget) };
}

export async function getBudget(db: BudgetDb | Tx, budgetId: string): Promise<BudgetRow | null> {
  const row = await db.budget.findUnique({ where: { id: budgetId }, select: BUDGET_SELECT });
  return row ? toBudget(row) : null;
}

// ---------- Tạo ----------

/** Kế hoạch mới (Nháp) kèm danh sách ngân sách (Nháp) của 1 nhãn / 1 kỳ. Nhãn đã có kế hoạch kỳ này → 409; dự án không có → 404. */
export async function createPlan(db: BudgetDb, input: { brandId: string; plan: PlanInput; userId: string }): Promise<PlanWithBudgets> {
  const { period, budgets } = input.plan;
  try {
    return await db.$transaction(async (tx) => {
      const projectIds = budgets.map((b) => b.projectId);
      const found = await tx.spaceProject.findMany({ where: { id: { in: projectIds } }, select: { id: true, projectCode: true, name: true, contractStatus: true } });
      const missing = projectIds.find((id) => !found.some((p) => p.id === id));
      if (missing) throw budgetNotFound(BUDGET_MSG.projectNotFound.replace("{project}", missing));
      // OGS-212: PRJ Đã kết thúc không sinh kỳ mới → không thêm ngân sách tháng mới.
      const ended = found.find((p) => isProjectEnded(p.contractStatus));
      if (ended) throw budgetUnprocessable(endedNoBudgetMessage(ended.projectCode ?? ended.name));
      if (await tx.budgetPlan.findUnique({ where: { brandId_period: { brandId: input.brandId, period } }, select: { id: true } })) {
        throw budgetConflict(BUDGET_MSG.planExists.replace("{period}", period));
      }
      const plan = await tx.budgetPlan.create({ data: { brandId: input.brandId, period, createdById: input.userId }, select: { id: true } });
      await tx.budget.createMany({
        data: budgets.map((b) => ({ planId: plan.id, brandId: input.brandId, projectId: b.projectId, period, amountLimit: BigInt(b.amountLimit) })),
      });
      return (await getPlan(tx, plan.id))!;
    }, TX_OPTIONS);
  } catch (err) {
    // 2 người tạo cùng lúc: khoá duy nhất (brand_id, period) chặn bản thứ 2.
    if (isUniqueViolation(err)) throw budgetConflict(BUDGET_MSG.planExists.replace("{period}", period));
    throw err;
  }
}

// ---------- Duyệt ----------

interface ApproveInput {
  actor: BudgetActor;
  customer: BudgetCustomerFacts;
  now?: Date;
}

function stamp(to: BudgetStatusValue, userId: string, now: Date) {
  return to === "SUBMITTED" ? { submittedById: userId, submittedAt: now } : { approvedById: userId, approvedAt: now };
}

/** POST /plans/:id/approve: Manager trong team → Đã trình (chỉ từ Nháp); CEO → Đã duyệt. Đổi có điều kiện trạng thái (song song → 409). */
export async function approvePlan(db: BudgetDb, input: ApproveInput & { planId: string }): Promise<PlanWithBudgets> {
  const now = input.now ?? new Date();
  return db.$transaction(async (tx) => {
    const plan = await tx.budgetPlan.findUnique({ where: { id: input.planId }, select: { status: true } });
    if (!plan) throw budgetNotFound(BUDGET_MSG.planNotFound);
    const from = plan.status as BudgetStatusValue;
    const step = approveStep(input.actor, input.customer, from, null);
    if ("error" in step) throw step.error;
    const moved = await tx.budgetPlan.updateMany({ where: { id: input.planId, status: from }, data: { status: step.to, ...stamp(step.to, input.actor.userId, now) } });
    const after = (await getPlan(tx, input.planId))!;
    if (moved.count !== 1) throw budgetConflict(budgetWrongStatusMessage(after.plan.status));
    return after;
  }, TX_OPTIONS);
}

/**
 * POST /budgets/:id/approve: Manager trong team → Đã trình; CEO → Đã duyệt (kế hoạch chưa Đã duyệt → 422). Khoá dòng ngân sách để không
 * chồng với lượt sửa Hạn mức (về Nháp) cùng lúc.
 */
export async function approveBudget(db: BudgetDb, input: ApproveInput & { budgetId: string }): Promise<BudgetRow> {
  const now = input.now ?? new Date();
  return db.$transaction(async (tx) => {
    const locked = await lockBudget(tx, input.budgetId);
    const step = approveStep(input.actor, input.customer, locked.status, locked.planStatus);
    if ("error" in step) throw step.error;
    await tx.budget.update({ where: { id: input.budgetId }, data: { status: step.to, ...stamp(step.to, input.actor.userId, now) } });
    return (await getBudget(tx, input.budgetId))!;
  }, TX_OPTIONS);
}

// ---------- Trả sửa (OGS-179) ----------

/**
 * Trả sửa từ nút "Chờ tôi duyệt": kế hoạch / ngân sách chưa có bước trả về → dùng trạng thái sẵn có Nháp (Đã trình → Nháp, xoá dấu trình —
 * như khi sửa Hạn mức), lý do ghi audit_log trong cùng giao dịch. Đổi có điều kiện `status = SUBMITTED` (đã đổi → 409). Quyền kiểm ở nơi
 * gọi (budget-server.ts).
 */
export async function returnPlanToDraft(db: BudgetDb, input: { planId: string; userId: string; reason: string; action: string }): Promise<PlanWithBudgets> {
  return db.$transaction(async (tx) => {
    const moved = await tx.budgetPlan.updateMany({
      where: { id: input.planId, status: "SUBMITTED" },
      data: { status: "DRAFT", submittedById: null, submittedAt: null },
    });
    const after = await getPlan(tx, input.planId);
    if (!after) throw budgetNotFound(BUDGET_MSG.planNotFound);
    if (moved.count !== 1) throw budgetConflict(budgetWrongStatusMessage(after.plan.status));
    await tx.auditLog.create({
      data: { actorId: input.userId, action: input.action, entityType: "budget_plan", entityId: input.planId, before: { status: "SUBMITTED" }, after: { status: "DRAFT", reason: input.reason } },
    });
    return after;
  }, TX_OPTIONS);
}

/** Như returnPlanToDraft cho 1 ngân sách — khoá dòng ngân sách để không chồng với yêu cầu chi / sửa Hạn mức cùng lúc. */
export async function returnBudgetToDraft(db: BudgetDb, input: { budgetId: string; userId: string; reason: string; action: string }): Promise<BudgetRow> {
  return db.$transaction(async (tx) => {
    const locked = await lockBudget(tx, input.budgetId);
    if (locked.status !== "SUBMITTED") throw budgetConflict(budgetWrongStatusMessage(locked.status));
    await tx.budget.update({ where: { id: input.budgetId }, data: { status: "DRAFT", submittedById: null, submittedAt: null } });
    await tx.auditLog.create({
      data: { actorId: input.userId, action: input.action, entityType: "budget", entityId: input.budgetId, before: { status: "SUBMITTED" }, after: { status: "DRAFT", reason: input.reason } },
    });
    return (await getBudget(tx, input.budgetId))!;
  }, TX_OPTIONS);
}

// ---------- Khoá dòng ngân sách ----------

interface LockedBudget extends BudgetMoney {
  id: string;
  status: BudgetStatusValue;
  planStatus: BudgetStatusValue;
}

/** SELECT … FOR UPDATE dòng ngân sách (kèm trạng thái kế hoạch) — lượt khác cùng ngân sách chờ tới khi giao dịch này xong. */
async function lockBudget(tx: Tx, budgetId: string): Promise<LockedBudget> {
  const rows = await tx.$queryRaw<
    { id: string; amount_limit: bigint; committed: bigint; used: bigint; status: string; plan_status: string }[]
  >`SELECT b."id", b."amount_limit", b."committed", b."used", b."status"::text AS "status", p."status"::text AS "plan_status"
      FROM "budgets" b JOIN "budget_plans" p ON p."id" = b."plan_id"
     WHERE b."id" = ${budgetId}
       FOR UPDATE OF b`;
  const r = rows[0];
  if (!r) throw budgetNotFound();
  return {
    id: r.id,
    amountLimit: Number(r.amount_limit),
    committed: Number(r.committed),
    used: Number(r.used),
    status: r.status as BudgetStatusValue,
    planStatus: r.plan_status as BudgetStatusValue,
  };
}

// ---------- Sửa Hạn mức ----------

/**
 * PATCH /budgets/:id { amount_limit }: khoá dòng, Hạn mức mới thấp hơn Đã cam kết + Đã dùng → 422 (không lưu). Khác số cũ → về Nháp,
 * xoá dấu duyệt cũ (duyệt lại 2 cấp; yêu cầu chi tiếp theo Bị chặn). Trùng số cũ → không đổi gì.
 */
export async function updateBudgetLimit(db: BudgetDb, input: { budgetId: string; amountLimit: number }): Promise<BudgetRow> {
  return db.$transaction(async (tx) => {
    const locked = await lockBudget(tx, input.budgetId);
    if (!limitCoversSpent(input.amountLimit, locked)) throw budgetUnprocessable(budgetLimitBelowSpentMessage(locked.committed + locked.used));
    const status = statusAfterLimitEdit(locked.status, locked.amountLimit, input.amountLimit);
    if (input.amountLimit !== locked.amountLimit) {
      await tx.budget.update({
        where: { id: input.budgetId },
        data: { amountLimit: BigInt(input.amountLimit), status, submittedById: null, submittedAt: null, approvedById: null, approvedAt: null },
      });
    }
    return (await getBudget(tx, input.budgetId))!;
  }, TX_OPTIONS);
}

// ---------- Yêu cầu chi ----------

export interface SpendOutcome {
  request: SpendRow;
  /** Số của ngân sách sau yêu cầu (chỉ Được chi mới đổi Đã cam kết). */
  budget: BudgetMoney;
}

/**
 * POST /budgets/:id/spend-requests. Trong 1 giao dịch: khoá dòng ngân sách → đọc lại số mới nhất → decideSpend (Bị chặn / Vượt hạn mức /
 * Được chi) → chỉ Được chi mới cộng Đã cam kết → luôn ghi 1 dòng spend_requests (decided_at = lúc tạo). Quyền kiểm TRƯỚC khi gọi (403 → không ghi).
 */
export async function createSpendRequest(
  db: BudgetDb,
  input: { budgetId: string; item: string; amount: number; userId: string; now?: Date },
): Promise<SpendOutcome> {
  const now = input.now ?? new Date();
  return db.$transaction(async (tx) => {
    const locked = await lockBudget(tx, input.budgetId);
    const decision = decideSpend({ ...locked, budgetStatus: locked.status }, input.amount);
    if (decision.result === "APPROVED") {
      await tx.budget.update({ where: { id: locked.id }, data: { committed: BigInt(decision.committedAfter) } });
    }
    const row = await tx.spendRequest.create({
      data: { budgetId: locked.id, item: input.item, amount: BigInt(input.amount), result: decision.result, requestedById: input.userId, decidedAt: now },
      select: { id: true, budgetId: true, item: true, amount: true, result: true, requestedById: true, decidedAt: true },
    });
    return {
      request: { ...row, amount: Number(row.amount), result: row.result as SpendResultValue },
      budget: { amountLimit: locked.amountLimit, committed: decision.committedAfter, used: locked.used },
    };
  }, TX_OPTIONS);
}
