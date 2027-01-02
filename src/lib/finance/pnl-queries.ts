import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { requireFinanceView } from "@/lib/finance/finance-access";
import { ymd } from "@/lib/finance/finance-model";
import { countsAsRevenue } from "@/lib/finance/finance-catalog";
import { andWhere, contractScope, expenseScope, invoiceScope, PNL_EXPENSE_WHERE, revenueDateWhere } from "@/lib/finance/finance-scope";
import {
  buildPnlReport,
  checkTotals,
  hasAnyFilter,
  hasContractFilter,
  type PnlFilterOptions,
  type PnlFilters,
  type PnlPeriod,
  type PnlView,
} from "@/lib/finance/pnl-model";
import { periodChecklists } from "@/lib/finance/period-close-queries";
import { sumChecklists } from "@/lib/finance/period-close-model";
import { pnlExpenseAmountOf } from "@/lib/finance/expense-tab-model";
import { loadPrepaidSlices } from "@/lib/finance/pnl-prepaid-queries";
import { prepaidPnlFact } from "@/lib/finance/prepaid-model";

// Đọc số cho báo cáo Doanh thu / Chi phí / Lợi nhuận (OGS-85) — server-only. Mỗi hàm export tự kiểm quyền trước khi đọc
// (finance.view). OGS-406: nhật ký khóa kỳ chuyển sang period-close-queries.ts; view có thêm trạng thái khóa + checklist của kỳ. Cách tính ở pnl-model.ts (thuần, có test). Không trả tên NV / nội dung khoản chi
// (không lộ lương cá nhân) — chỉ mã, ngày, số tiền.

const num = (d: Prisma.Decimal | number | null | undefined): number => (d == null ? 0 : Number(d));
const day = (ymdText: string) => new Date(`${ymdText}T00:00:00.000Z`);

/** Số bản ghi tối đa mỗi danh sách "Chưa phân loại" (phần còn lại báo "Còn N bản ghi nữa"). */
export const UNCLASSIFIED_LIMIT = 200;

/**
 * Lọc hợp đồng theo khách / dự án / dịch vụ / nguồn lead (qua dự án của hợp đồng). null = không lọc.
 * Nguồn lead (OGS-129, thay Kênh của dự án): khách gắn với dự án của hợp đồng có Nguồn lead mang tên đã chọn. Lọc cả khách lẫn
 * nguồn → cùng 1 khách phải khớp cả hai. OGS-201: + Client / Brand của bộ lọc chung (finance-scope.ts — AND thêm).
 */
export function contractScopeWhere(f: PnlFilters): Prisma.FinContractWhereInput | null {
  if (!hasContractFilter(f)) return null;
  return andWhere<Prisma.FinContractWhereInput>(legacyContractWhere(f), contractScope(f));
}

function legacyContractWhere(f: PnlFilters): Prisma.FinContractWhereInput | null {
  if (!(f.customerId || f.projectId || f.serviceId || f.leadSource)) return null;
  const project: Prisma.SpaceProjectWhereInput = {};
  if (f.serviceId) project.serviceCategoryId = f.serviceId;
  if (f.customerId || f.leadSource) {
    project.crmCustomerLinks = {
      some: {
        ...(f.customerId ? { customerId: f.customerId } : {}),
        ...(f.leadSource ? { customer: { is: { leadSource: { is: { name: f.leadSource } } } } } : {}),
      },
    };
  }
  return {
    projectId: f.projectId ? f.projectId : { not: null },
    ...(Object.keys(project).length > 0 ? { project: { is: project } } : {}),
  };
}

/** Khoản chi trong phạm vi lọc: bộ lọc cũ → chỉ khoản chi gắn hợp đồng khớp; Client / Brand "Không gắn" → gồm cả khoản chi không gắn hợp đồng. */
function expenseScopeWhere(f: PnlFilters): Prisma.FinExpenseWhereInput | null {
  if (!hasContractFilter(f)) return null;
  const legacy = legacyContractWhere(f);
  return andWhere<Prisma.FinExpenseWhereInput>(legacy ? { contract: { is: legacy } } : null, expenseScope(f));
}

export async function loadPnlView(period: PnlPeriod, filters: PnlFilters): Promise<PnlView> {
  await requireFinanceView();
  const range = { gte: day(period.from), lt: day(period.toExclusive) };
  const expenseWhere = expenseScopeWhere(filters);
  // OGS-203: hóa đơn có Khách hàng / Dự án riêng (hợp đồng không bắt buộc) → Client / Brand theo invoiceScope; bộ lọc cũ (khách / dự án /
  // dịch vụ / nguồn lead của tab) vẫn qua hợp đồng như trước.
  const legacy = legacyContractWhere(filters);
  // OGS-401 (D1): hóa đơn vào kỳ theo Ngày ghi nhận doanh thu, trống thì ngày hóa đơn (revenueDateWhere) — cùng luật Tổng quan + CEO.
  const invoiceWhere = andWhere<Prisma.FinInvoiceWhereInput>(revenueDateWhere(range), legacy ? { contract: { is: legacy } } : null, invoiceScope(filters));
  const lastMonth = period.months[period.months.length - 1];
  const [invoices, expenses, prepaid, plan, options, totals, locks, checklists] = await Promise.all([
    db.finInvoice.findMany({
      where: invoiceWhere,
      select: { id: true, code: true, amountExVat: true, revenueType: true, projectId: true, contractId: true, contract: { select: { code: true, projectId: true } } },
      orderBy: [{ issueDate: "asc" }, { code: "asc" }],
    }),
    db.finExpense.findMany({
      // OGS-203: khoản chi có Sub-category "Ghi P&L = Không" (334, 3383, 3335, 3331, 242) không vào báo cáo.
      where: andWhere<Prisma.FinExpenseWhereInput>({ date: range }, PNL_EXPENSE_WHERE, expenseWhere),
      select: { id: true, code: true, date: true, amountExVat: true, fxFeeAmount: true, contractId: true, categoryId: true, costCenter: { select: { code: true } } },
      orderBy: [{ date: "asc" }, { code: "asc" }],
    }),
    // OGS-448: phân bổ chi phí trả trước — phần của từng tháng trong kỳ vào Chi phí G&A (cùng phạm vi lọc).
    loadPrepaidSlices(period.months[0], lastMonth, expenseWhere),
    hasContractFilter(filters) ? Promise.resolve([]) : db.finPlanLine.findMany({ where: { month: { in: period.months } }, select: { month: true, lineKey: true, amount: true } }),
    loadPnlFilterOptions(),
    hasAnyFilter(filters)
      ? Promise.resolve(null)
      : Promise.all([
          // Kiểm tổng: chỉ hóa đơn loại Doanh thu (OGS-182 — Đặt cọc / Thu hộ không phải doanh thu).
          db.finInvoice.aggregate({ where: andWhere<Prisma.FinInvoiceWhereInput>(revenueDateWhere(range), { revenueType: "REVENUE" }), _sum: { amountExVat: true } }),
          db.finExpense.aggregate({ where: andWhere<Prisma.FinExpenseWhereInput>({ date: range }, PNL_EXPENSE_WHERE), _sum: { amountExVat: true, fxFeeAmount: true } }),
        ]),
    // OGS-406: thẻ Kỳ báo cáo + ô Cần kiểm trước khóa kỳ (cả công ty, không theo bộ lọc).
    db.finPeriodLock.count({ where: { month: { in: period.months } } }),
    periodChecklists(period.months),
  ]);

  const report = buildPnlReport({
    period,
    filters,
    invoices: invoices.map((i) => ({ amountExVat: num(i.amountExVat), revenueType: i.revenueType })),
    // OGS-432: chi phí P&L = trước VAT + phí ngoại tệ (khoản chi cũ không có phí → như trước).
    expenses: [
      ...expenses.map((e) => ({ amountExVat: pnlExpenseAmountOf({ amountExVat: num(e.amountExVat), fxFeeAmount: e.fxFeeAmount == null ? null : num(e.fxFeeAmount) }), hasContract: !!e.contractId, ccCode: e.costCenter?.code ?? null, categoryId: e.categoryId })),
      ...prepaid.map(prepaidPnlFact),
    ],
    plan: plan.map((p) => ({ month: p.month, lineKey: p.lineKey, amount: num(p.amount) })),
  });
  // OGS-448: tổng đọc thẳng = khoản chi tính theo ngày chi + phần phân bổ trả trước của kỳ (khi không lọc, prepaid = cả công ty).
  const prepaidTotal = prepaid.reduce((s, x) => s + x.amount, 0);
  const check = totals ? checkTotals(report.actuals, num(totals[0]._sum.amountExVat), num(totals[1]._sum.amountExVat) + num(totals[1]._sum.fxFeeAmount) + prepaidTotal) : null;

  // Thiếu CC: khoản chi theo ngày chi + khoản trả trước có phần phân bổ trong kỳ (1 dòng / khoản, số = phần phân bổ của kỳ).
  const prepaidNoCc = new Map<string, { id: string; code: string; date: Date; amountExVat: number }>();
  for (const x of prepaid) {
    if (x.ccCode) continue;
    const cur = prepaidNoCc.get(x.expenseId);
    if (cur) cur.amountExVat += x.amount;
    else prepaidNoCc.set(x.expenseId, { id: x.expenseId, code: x.code, date: day(x.expenseDate), amountExVat: x.amount });
  }
  const noCc = [...expenses.filter((e) => !e.costCenter).map((e) => ({ id: e.id, code: e.code, date: e.date, amountExVat: num(e.amountExVat) })), ...prepaidNoCc.values()];
  // "Chưa phân loại" chỉ liệt kê hóa đơn được tính vào Doanh thu (OGS-182).
  const noProject = invoices.filter((i) => countsAsRevenue(i.revenueType) && !i.projectId && !i.contract?.projectId);
  return {
    periodKey: period.key,
    filters,
    report,
    lock: { lockedMonths: locks, months: period.months.length },
    checklist: sumChecklists(period.months.map((m) => checklists.get(m)!)),
    check,
    unclassified: {
      expenses: noCc.slice(0, UNCLASSIFIED_LIMIT).map((e) => ({ id: e.id, code: e.code, date: ymd(e.date)!, amountExVat: Math.round(e.amountExVat) })),
      expenseCount: noCc.length,
      invoices: noProject
        .slice(0, UNCLASSIFIED_LIMIT)
        .map((i) => ({ id: i.id, code: i.code, contractId: i.contractId, contractCode: i.contract?.code ?? null, amountExVat: num(i.amountExVat) })),
      invoiceCount: noProject.length,
    },
    options,
  };
}

/** Lựa chọn của bộ lọc: chỉ khách / dự án / dịch vụ đang có hợp đồng Finance; Cost Center = danh mục CC. */
export async function loadPnlFilterOptions(): Promise<PnlFilterOptions> {
  await requireFinanceView();
  const [projects, costCenters, leadSources] = await Promise.all([
    db.spaceProject.findMany({
      where: { finContracts: { some: {} } },
      select: {
        id: true,
        projectCode: true,
        name: true,
        serviceCategory: { select: { id: true, name: true } },
        crmCustomerLinks: { select: { customer: { select: { id: true, code: true, name: true } } } },
      },
      orderBy: { name: "asc" },
      take: 2000,
    }),
    db.finCostCenter.findMany({ select: { code: true, name: true }, orderBy: { code: "asc" } }),
    // Mọi nguồn trong danh mục Nguồn lead (mọi space CRM) — gộp theo tên.
    db.crmLeadSource.findMany({ select: { name: true }, distinct: ["name"], orderBy: { name: "asc" }, take: 500 }),
  ]);
  const customers = new Map<string, string>();
  const services = new Map<string, string>();
  for (const p of projects) {
    if (p.serviceCategory) services.set(p.serviceCategory.id, p.serviceCategory.name);
    for (const l of p.crmCustomerLinks) customers.set(l.customer.id, `${l.customer.code ? `${l.customer.code} · ` : ""}${l.customer.name}`);
  }
  const sorted = (m: Map<string, string>) => [...m].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label, "vi"));
  return {
    customers: sorted(customers),
    projects: projects.map((p) => ({ value: p.id, label: `${p.projectCode ? `${p.projectCode} · ` : ""}${p.name}` })),
    services: sorted(services),
    leadSources: leadSources.map((s) => ({ value: s.name, label: s.name })).sort((a, b) => a.label.localeCompare(b.label, "vi")),
    costCenters: costCenters.map((c) => ({ value: c.code, label: `${c.code} · ${c.name}` })),
  };
}
