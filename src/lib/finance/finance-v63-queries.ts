import "server-only";
import type { Prisma, WorkItemStatus } from "@prisma/client";
import { db } from "@/lib/db";
import { readableWorkItemWhere } from "@/lib/authz";
import type { AuthSession } from "@/lib/require-auth";
import { requireFinanceView } from "@/lib/finance/finance-access";
import { loadBankRows, loadContractRows, loadExpenseRows, loadInvoiceRows } from "@/lib/finance/finance-queries";
import { contractStatusOfCode, invoiceStatusMatches, type FinanceFilters } from "@/lib/finance/finance-filter-model";
import {
  andWhere,
  contractScope,
  dbDay,
  expenseScope,
  invoiceDateWhere,
  invoiceScope,
  PNL_EXPENSE_WHERE,
  receivableInvoiceWhere,
  receivedLegWhere,
  taskDeadlineWhere,
  unpaidExpenseWhere,
  workItemScope,
} from "@/lib/finance/finance-scope";
import { buildDashboard, dashboardPeriod, type DashboardView } from "@/lib/finance/finance-dashboard-model";
import { ymd, type BankRow, type ContractRow, type ExpenseRow, type InvoiceRow } from "@/lib/finance/finance-model";

// Đọc dữ liệu cho khung 9 tab /finance V6.3 (OGS-201) — server-only, KHÔNG "use server". Mỗi hàm export tự kiểm finance.view trước khi
// đọc (requireFinanceView — cache theo request). Bộ lọc chung: finance-filter-model.ts; Client / Brand qua dự án: finance-scope.ts.

const num = (d: Prisma.Decimal | number | null | undefined): number => (d == null ? 0 : Number(d));
const dateRange = (f: Pick<FinanceFilters, "from" | "to">) => ({ gte: dbDay(f.from), lte: dbDay(f.to) });

// ---------- Lựa chọn Client / Brand ----------

export interface ScopeOptions {
  clients: { value: string; label: string }[];
  brands: { value: string; label: string }[];
}

/**
 * Client = khách gắn dự án có hợp đồng Finance, khách có phụ lục V6.3 hoặc khách của hóa đơn (OGS-203); Brand = nhãn có phụ lục V6.3 (Brand của dự án suy từ phụ lục).
 * "Không gắn" do giao diện thêm.
 */
export async function loadScopeOptions(): Promise<ScopeOptions> {
  await requireFinanceView();
  const [customers, brands] = await Promise.all([
    db.crmCustomer.findMany({
      // OGS-203: + khách lưu thẳng ở hóa đơn (hóa đơn "Không gắn" hợp đồng / dự án).
      where: { OR: [{ projectLinks: { some: { project: { finContracts: { some: {} } } } } }, { annexes: { some: {} } }, { finInvoices: { some: {} } }] },
      select: { id: true, code: true, name: true },
      orderBy: { name: "asc" },
      take: 2000,
    }),
    db.customerBrand.findMany({
      where: { annexes: { some: {} } },
      select: { id: true, name: true, customer: { select: { name: true } } },
      orderBy: { name: "asc" },
      take: 2000,
    }),
  ]);
  const byLabel = (a: { label: string }, b: { label: string }) => a.label.localeCompare(b.label, "vi");
  return {
    clients: customers.map((c) => ({ value: c.id, label: `${c.code ? `${c.code} · ` : ""}${c.name}` })).sort(byLabel),
    brands: brands.map((b) => ({ value: b.id, label: `${b.name} · ${b.customer.name}` })).sort(byLabel),
  };
}

// ---------- Dashboard ----------

export async function loadDashboardView(f: FinanceFilters): Promise<DashboardView> {
  await requireFinanceView();
  const to = dbDay(f.to);
  // Thẻ Doanh thu + bảng P&L: chỉ đọc TRỌN 3 tháng kết thúc ở tháng chứa To (khớp tab P&L của cùng tháng).
  const period = dashboardPeriod(f.to);
  const periodDates = { gte: dbDay(period.from), lte: dbDay(period.to) };
  const arWhere = andWhere<Prisma.FinInvoiceWhereInput>(receivableInvoiceWhere(f.to), invoiceScope(f));
  const [invoices, expenses, receivables, received, payables, bank] = await Promise.all([
    db.finInvoice.findMany({
      where: andWhere<Prisma.FinInvoiceWhereInput>({ issueDate: periodDates }, invoiceScope(f)),
      select: { issueDate: true, amountExVat: true, revenueType: true },
    }),
    db.finExpense.findMany({
      // OGS-203: bảng P&L chỉ gồm khoản chi Ghi P&L (khoản chi cũ chưa phân loại vẫn tính).
      where: andWhere<Prisma.FinExpenseWhereInput>({ date: periodDates }, PNL_EXPENSE_WHERE, expenseScope(f)),
      select: { date: true, amountExVat: true, contractId: true, categoryId: true, costCenter: { select: { code: true } } },
    }),
    // Phải thu: chỉ hóa đơn loại Doanh thu có ngày ≤ To (cột số, không kéo chặng); "đã về OGS" cộng ở DB theo hóa đơn.
    db.finInvoice.findMany({
      where: arWhere,
      select: { id: true, amountExVat: true, vatRate: true },
    }),
    db.finInvoiceLeg.groupBy({
      by: ["invoiceId"],
      where: andWhere<Prisma.FinInvoiceLegWhereInput>(receivedLegWhere(f.to), { invoice: { is: arWhere } }),
      _sum: { amount: true },
    }),
    // Phải trả: DB chỉ trả khoản chi tới ngày To mà chưa trả.
    db.finExpense.findMany({
      where: andWhere<Prisma.FinExpenseWhereInput>(unpaidExpenseWhere(f.to), expenseScope(f)),
      select: { amountExVat: true, vatRate: true },
    }),
    // Số dư NH: KHÔNG theo Client / Brand (giao dịch NH không gắn dự án). Cộng ở DB theo chiều.
    db.finBankTransaction.groupBy({ by: ["direction"], where: { date: { lte: to } }, _sum: { amount: true } }),
  ]);
  const receivedOf = new Map(received.map((r) => [r.invoiceId, num(r._sum.amount)]));
  return buildDashboard({
    to: f.to,
    scoped: !!(f.client || f.brand),
    invoices: invoices.map((i) => ({ issueDate: ymd(i.issueDate), amountExVat: num(i.amountExVat), revenueType: i.revenueType })),
    expenses: expenses.map((e) => ({ date: ymd(e.date)!, amountExVat: num(e.amountExVat), hasContract: !!e.contractId, ccCode: e.costCenter?.code ?? null, categoryId: e.categoryId })),
    receivables: receivables.map((i) => ({ amountExVat: num(i.amountExVat), vatRate: num(i.vatRate), received: receivedOf.get(i.id) ?? 0 })),
    payables: payables.map((e) => ({ amountExVat: num(e.amountExVat), vatRate: num(e.vatRate) })),
    // Đã gộp ≤ To ở DB → ngày = To.
    bank: bank.map((b) => ({ date: f.to, direction: b.direction, amount: num(b._sum.amount) })),
  });
}

// ---------- Tasks (việc FIN) ----------

export interface FinTaskRow {
  id: string;
  code: string | null;
  title: string;
  assigneeName: string | null;
  deadline: string | null;
  status: string;
  /** Màn chi tiết việc (cùng màn Công việc) — null khi việc không thuộc space. */
  href: string | null;
}

/** Số việc tối đa 1 lần hiện (phần còn lại báo "Còn N việc nữa"). */
export const FIN_TASK_LIMIT = 500;

/**
 * Việc thuộc Không gian Finance (work_item.area = FINANCE — OGS-171) — ĐÚNG bản ghi của màn Công việc, không sao chép. Chỉ việc người xem
 * đã được thấy ở màn Công việc (readableWorkItemWhere: thành viên space HR & FIN + Mức bảo mật). Lọc Status, hạn trong From–To,
 * Client / Brand của dự án gắn với việc.
 */
export async function loadFinTasks(session: AuthSession, f: FinanceFilters): Promise<{ rows: FinTaskRow[]; total: number }> {
  await requireFinanceView();
  const where = andWhere<Prisma.WorkItemWhereInput>(
    readableWorkItemWhere(session),
    { area: "FINANCE" },
    taskDeadlineWhere(f.from, f.to),
    f.status ? { status: f.status as WorkItemStatus } : null,
    workItemScope(f),
  );
  const [items, total] = await Promise.all([
    db.workItem.findMany({
      where,
      select: {
        id: true,
        title: true,
        status: true,
        deadline: true,
        taskCode: true,
        taskNumber: true,
        spaceId: true,
        space: { select: { key: true } },
        assignee: { select: { name: true } },
      },
      // Việc chưa có hạn vẫn hiện (taskDeadlineWhere), xếp cuối.
      orderBy: [{ deadline: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }],
      take: FIN_TASK_LIMIT,
    }),
    db.workItem.count({ where }),
  ]);
  return {
    total,
    rows: items.map((w) => ({
      id: w.id,
      code: w.taskCode ?? (w.space && w.taskNumber ? `${w.space.key}-${w.taskNumber}` : null),
      title: w.title,
      assigneeName: w.assignee?.name ?? null,
      deadline: ymd(w.deadline),
      status: w.status,
      href: w.spaceId ? `/spaces/${w.spaceId}/work-items/${w.id}` : null,
    })),
  };
}

// ---------- Tab dùng lại màn cũ ----------

/**
 * Hóa đơn: ngày hóa đơn trong From–To (kể cả hóa đơn CHƯA có ngày — invoiceDateWhere) + Client / Brand; Status = Payment Status (tính
 * sẵn → lọc sau khi tính).
 */
export async function loadInvoiceRowsFor(f: FinanceFilters): Promise<InvoiceRow[]> {
  const rows = await loadInvoiceRows(andWhere<Prisma.FinInvoiceWhereInput>(invoiceDateWhere(f.from, f.to), invoiceScope(f)));
  return rows.filter((r) => invoiceStatusMatches(f.status, r.paymentStatus));
}

/** Hợp đồng: Client / Brand + Contract Status (không lọc ngày). */
export async function loadContractRowsFor(f: FinanceFilters): Promise<ContractRow[]> {
  const status = f.status ? contractStatusOfCode(f.status) : null;
  return loadContractRows(andWhere<Prisma.FinContractWhereInput>(contractScope(f), status ? { status } : null));
}

/**
 * Khoản chi: ngày chi trong From–To + Client / Brand; Status Đã trả (đã nối giao dịch NH) / Chưa trả.
 * `editId` (?edit= — link "Sửa khoản chi" từ tab P&L): luôn có dòng đó dù ngoài bộ lọc, để form sửa mở được.
 */
export async function loadExpenseRowsFor(f: FinanceFilters, editId: string | null): Promise<ExpenseRow[]> {
  const status: Prisma.FinExpenseWhereInput | null =
    f.status === "PAID" ? { bankTransactionId: { not: null } } : f.status === "UNPAID" ? { bankTransactionId: null } : null;
  const rows = await loadExpenseRows(andWhere<Prisma.FinExpenseWhereInput>({ date: dateRange(f) }, expenseScope(f), status));
  if (!editId || rows.some((r) => r.id === editId)) return rows;
  return [...(await loadExpenseRows({ id: editId })), ...rows];
}

/** Giao dịch NH: ngày trong From–To (không theo Client / Brand). */
/** OGS-250: 25 cột sheet 05 — số dư tính trên mọi giao dịch, rồi lọc theo From–To (Transaction Date). */
export async function loadBankRowsFor(f: FinanceFilters): Promise<BankRow[]> {
  return loadBankRows({ from: f.from, to: f.to });
}
