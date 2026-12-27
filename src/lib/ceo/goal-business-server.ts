import "server-only";
import { getLocale } from "next-intl/server";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { can } from "@/lib/rbac/can";
import type { AuthzSession } from "@/lib/permissions";
import { financeViewerOf } from "@/lib/finance/finance-access";
import { loadInvoiceRevenueRows } from "@/lib/finance/finance-queries";
import { readableProjectIds, readableProjectWhere } from "@/lib/projects/project-access";
import { CEO_PERMISSION } from "@/lib/ceo/ceo-overview-model";
import { bizMessages, toBizLocale, type BizLocale, type BizMessages } from "@/lib/ceo/goal-business-i18n";
import {
  amountHidden,
  attainmentFor,
  coveringRange,
  isAutoSource,
  nextProjectLinks,
  outcomeOf,
  resolveBizWrite,
  sumRevenue,
  type BizExisting,
  type BizWrite,
  type RevenueInvoice,
} from "@/lib/ceo/goal-business-model";
import type { BizFormValue, BizGoalView, BizProjectOption, GoalBizPanelData } from "@/lib/ceo/goal-business-types";
import {
  buildYearGoals,
  GOAL_CARD_KEYS,
  GOAL_CARD_SOURCE,
  pickYearGoal,
  yearEnd,
  yearStart,
  type GoalCardKey,
  type YearGoalRow,
  type YearGoalsData,
} from "@/lib/ceo/ceo-goal-cards-model";
import type { Ymd } from "@/lib/calendar-time";

// Phần máy chủ của "Mục tiêu kinh doanh" (OGS-78): đọc goal kinh doanh + tính kết quả theo quyền người xem, nạp dự án cho form,
// lưu trường kinh doanh + liên kết dự án. Server-only, KHÔNG "use server" (không thành endpoint / không mở cho API · MCP).
// Quyền: xem tab / sửa trường kinh doanh = "Xem Tổng quan CEO" (ceo.view); số tiền VND = finance.view (đọc qua loader Finance
// loadInvoiceRevenueRows — tự kiểm finance.view). Người không có finance.view: dữ liệu trả về KHÔNG chứa số tiền nào.

/** Ngôn ngữ chung của người xem (OGS-73: hồ sơ → cookie → VI). */
export async function getBizLocale(): Promise<BizLocale> {
  return toBizLocale(await getLocale());
}

export async function getBizT(): Promise<BizMessages> {
  return bizMessages(await getBizLocale());
}

export async function bizAccessOf(userId: string): Promise<{ canEditBusiness: boolean; canViewMoney: boolean }> {
  const [ceo, fin] = await Promise.all([can(userId, CEO_PERMISSION), financeViewerOf(userId)]);
  return { canEditBusiness: ceo, canViewMoney: fin.canView };
}

const ymdOf = (d: Date | null | undefined): Ymd | null => (d ? d.toISOString().slice(0, 10) : null);
const numOf = (d: Prisma.Decimal | null | undefined): number | null => (d == null ? null : Number(d));

const BIZ_GOAL_SELECT = {
  id: true,
  title: true,
  isBusiness: true,
  unit: true,
  direction: true,
  targetValue: true,
  priorYearEstimate: true,
  periodStart: true,
  periodEnd: true,
  source: true,
  endDate: true,
  updatedAt: true,
  owner: { select: { id: true, name: true } },
} satisfies Prisma.GoalSelect;
type BizGoalRow = Prisma.GoalGetPayload<{ select: typeof BIZ_GOAL_SELECT }>;

/** Đọc hóa đơn 1 lần cho mọi mục tiêu doanh thu (chỉ khi người xem có finance.view). */
async function revenueInvoicesFor(rows: readonly BizGoalRow[], canViewMoney: boolean): Promise<RevenueInvoice[]> {
  if (!canViewMoney) return [];
  const range = coveringRange(
    rows.filter((r) => r.source === "FINANCE_REVENUE").map((r) => ({ periodStart: ymdOf(r.periodStart), periodEnd: ymdOf(r.periodEnd) })),
  );
  return range ? loadInvoiceRevenueRows(range.from, range.to) : [];
}

function toView(row: BizGoalRow, invoices: readonly RevenueInvoice[], canViewMoney: boolean, computedAt: Date): BizGoalView {
  const periodStart = ymdOf(row.periodStart);
  const periodEnd = ymdOf(row.periodEnd);
  const hidden = amountHidden(row.unit, canViewMoney);
  const revenue = row.source === "FINANCE_REVENUE" && !hidden && periodStart && periodEnd ? sumRevenue(invoices, periodStart, periodEnd) : null;
  const outcome = hidden ? ({ kind: "missing", reason: "none" } as const) : outcomeOf(row.source, revenue);
  const target = hidden ? null : numOf(row.targetValue);
  const auto = isAutoSource(row.source);
  return {
    id: row.id,
    title: row.title,
    unit: row.unit,
    direction: row.direction,
    source: row.source,
    periodStart,
    periodEnd,
    milestone: ymdOf(row.endDate),
    owner: row.owner,
    target,
    outcome,
    attainment: hidden ? null : attainmentFor(outcome, target, row.direction),
    moneyHidden: hidden,
    updatedAt: (auto ? computedAt : row.updatedAt).toISOString(),
    updatedIsComputed: auto,
  };
}

/**
 * 4 thẻ năm `year` + Insight nổi bật của tab Mục tiêu kinh doanh (OGS-188). Người gọi đã kiểm quyền xem /ceo (ceo.overview | ceo.view).
 * Mục tiêu chọn theo năm (pickYearGoal); "Đã ghi nhận" = hóa đơn loại Doanh thu trước VAT trong kỳ của mục tiêu doanh thu — chỉ đọc khi
 * có finance.view (loadInvoiceRevenueRows tự kiểm lại). Không có finance.view → dữ liệu trả về không chứa số tiền nào.
 */
export async function loadYearGoalCards(session: AuthzSession, year: number): Promise<YearGoalsData> {
  const { canViewMoney } = await bizAccessOf(session.user.id);
  const rows = await db.goal.findMany({
    where: {
      isBusiness: true,
      source: { in: GOAL_CARD_KEYS.map((k) => GOAL_CARD_SOURCE[k]) },
      periodStart: { gte: new Date(`${yearStart(year)}T00:00:00.000Z`) },
      periodEnd: { lte: new Date(`${yearEnd(year)}T00:00:00.000Z`) },
    },
    select: { id: true, unit: true, direction: true, targetValue: true, priorYearEstimate: true, periodStart: true, periodEnd: true, source: true, updatedAt: true },
    orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
    take: 200,
  });
  const pool = rows.map((r) => ({ ...r, periodStart: ymdOf(r.periodStart), periodEnd: ymdOf(r.periodEnd) }));
  const goals = {} as Record<GoalCardKey, YearGoalRow | null>;
  for (const key of GOAL_CARD_KEYS) {
    const g = pickYearGoal(pool, GOAL_CARD_SOURCE[key], year);
    goals[key] = g ? { id: g.id, unit: g.unit, direction: g.direction, target: numOf(g.targetValue), priorYearEstimate: numOf(g.priorYearEstimate) } : null;
  }
  const revenueGoal = goals.revenue ? pool.find((g) => g.id === goals.revenue!.id) : undefined;
  let recordedRevenue: number | null = null;
  if (canViewMoney && revenueGoal?.periodStart && revenueGoal.periodEnd) {
    const invoices = await loadInvoiceRevenueRows(revenueGoal.periodStart, revenueGoal.periodEnd);
    recordedRevenue = sumRevenue(invoices, revenueGoal.periodStart, revenueGoal.periodEnd);
  }
  return buildYearGoals({ year, goals, recordedRevenue, canViewMoney });
}

const PROJECT_OPTION_SELECT = {
  id: true,
  name: true,
  projectCode: true,
  spaceId: true,
  space: { select: { name: true } },
} satisfies Prisma.SpaceProjectSelect;

function toProjectOption(p: Prisma.SpaceProjectGetPayload<{ select: typeof PROJECT_OPTION_SELECT }>): BizProjectOption {
  return { id: p.id, name: p.name, code: p.projectCode, spaceId: p.spaceId, spaceName: p.space.name };
}

/** Dự án người xem xem được (ô chọn dự án của form). */
export async function loadBizProjectOptions(session: AuthzSession): Promise<BizProjectOption[]> {
  const rows = await db.spaceProject.findMany({
    where: await readableProjectWhere(session),
    select: PROJECT_OPTION_SELECT,
    orderBy: [{ space: { name: "asc" } }, { name: "asc" }],
    take: 1000,
  });
  return rows.map(toProjectOption);
}

/** Quyền + danh mục cho form tạo goal ở /goals (dự án chỉ nạp khi có quyền sửa trường kinh doanh). */
export async function loadBizFormContext(session: AuthzSession) {
  const access = await bizAccessOf(session.user.id);
  return { ...access, projectOptions: access.canEditBusiness ? await loadBizProjectOptions(session) : [] };
}

const EMPTY_FORM: BizFormValue = {
  isBusiness: false,
  unit: "",
  direction: "HIGHER_BETTER",
  target: "",
  targetHidden: false,
  estimate: "",
  estimateHidden: false,
  periodStart: "",
  periodEnd: "",
  source: "NONE",
  projectIds: [],
};

/** Phần "Mục tiêu kinh doanh" ở trang chi tiết goal. Người gọi đã kiểm quyền xem Goals (requireGoalViewer — OGS-267: chỉ CEO). null = goal không tồn tại. */
export async function loadGoalBizPanel(session: AuthzSession, goalId: string): Promise<GoalBizPanelData | null> {
  const [row, links, ctx] = await Promise.all([
    db.goal.findUnique({ where: { id: goalId }, select: BIZ_GOAL_SELECT }),
    db.goalProject.findMany({
      where: { goalId },
      select: { project: { select: PROJECT_OPTION_SELECT } },
      orderBy: { createdAt: "asc" },
    }),
    loadBizFormContext(session),
  ]);
  if (!row) return null;
  const readable = await readableProjectIds(session, links.map((l) => l.project.id));
  const linkedProjects = links.filter((l) => readable.has(l.project.id)).map((l) => toProjectOption(l.project));
  const invoices = row.isBusiness ? await revenueInvoicesFor([row], ctx.canViewMoney) : [];
  const view = row.isBusiness ? toView(row, invoices, ctx.canViewMoney, new Date()) : null;
  const hidden = amountHidden(row.unit, ctx.canViewMoney);
  const target = numOf(row.targetValue);
  const estimate = numOf(row.priorYearEstimate);
  return {
    ...ctx,
    view,
    linkedProjects,
    hiddenProjectCount: links.length - linkedProjects.length,
    form: {
      ...EMPTY_FORM,
      isBusiness: row.isBusiness,
      unit: row.unit ?? "",
      direction: row.direction,
      target: hidden || target === null ? "" : String(target),
      targetHidden: hidden && target !== null,
      estimate: hidden || estimate === null ? "" : String(estimate),
      estimateHidden: hidden && estimate !== null,
      periodStart: ymdOf(row.periodStart) ?? "",
      periodEnd: ymdOf(row.periodEnd) ?? "",
      source: row.source,
      projectIds: linkedProjects.map((p) => p.id),
    },
  };
}

// ---------- Ghi ----------

/**
 * Kiểm quyền + dữ liệu trường kinh doanh. Cần "Xem Tổng quan CEO" (spec mục 8); lỗi → ActionError theo ngôn ngữ người dùng.
 * Trả dữ liệu ghi Goal + danh sách dự án (undefined = không đổi liên kết).
 */
export async function prepareBizWrite(
  session: AuthzSession,
  existing: BizExisting | null,
  raw: unknown,
): Promise<{ goal: Prisma.GoalUncheckedUpdateInput; projectIds: string[] | undefined }> {
  const [t, access] = await Promise.all([getBizT(), bizAccessOf(session.user.id)]);
  if (!access.canEditBusiness) throw new ActionError(t.errors.forbidden);
  const r = resolveBizWrite(existing, raw, access.canViewMoney);
  if (!r.ok) throw new ActionError(t.errors[r.error]);
  const w: BizWrite = r.data;
  if (w.projectIds && w.projectIds.length > 0) {
    const readable = await readableProjectIds(session, w.projectIds);
    if (w.projectIds.some((id) => !readable.has(id))) throw new ActionError(t.errors.projectNotFound);
  }
  const goal: Prisma.GoalUncheckedUpdateInput = { isBusiness: w.isBusiness };
  if (w.isBusiness) {
    goal.unit = w.unit;
    goal.direction = w.direction;
    goal.source = w.source;
    goal.periodStart = w.periodStart ? new Date(`${w.periodStart}T00:00:00.000Z`) : undefined;
    goal.periodEnd = w.periodEnd ? new Date(`${w.periodEnd}T00:00:00.000Z`) : undefined;
    if (w.targetValue !== undefined) goal.targetValue = w.targetValue;
    if (w.priorYearEstimate !== undefined) goal.priorYearEstimate = w.priorYearEstimate;
  }
  return { goal, projectIds: w.projectIds };
}

/** Liên kết dự án: phần người sửa xem được = đúng danh sách đã chọn; liên kết tới dự án họ không xem được giữ nguyên. */
export async function syncGoalProjects(
  tx: Prisma.TransactionClient,
  session: AuthzSession,
  goalId: string,
  projectIds: readonly string[],
): Promise<void> {
  const current = (await tx.goalProject.findMany({ where: { goalId }, select: { projectId: true } })).map((l) => l.projectId);
  const readable = await readableProjectIds(session, [...current, ...projectIds]);
  const { add, remove } = nextProjectLinks(current, projectIds, readable);
  if (remove.length > 0) await tx.goalProject.deleteMany({ where: { goalId, projectId: { in: remove } } });
  if (add.length > 0) await tx.goalProject.createMany({ data: add.map((projectId) => ({ goalId, projectId })), skipDuplicates: true });
}
