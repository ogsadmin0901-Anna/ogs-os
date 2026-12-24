import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { humanUserWhere } from "@/lib/system-users";
import { vnDateOnly } from "@/lib/vn-time";
import { requireFinanceRecon, requireFinanceView } from "@/lib/finance/finance-access";
import {
  buildAging,
  buildMatRows,
  contractFacts,
  filterMatRows,
  invoiceFacts,
  legCountsAsReceived,
  withVat,
  type AgingView,
  type InvoiceFacts,
  type LineStatus,
  type MatRow,
} from "@/lib/finance/finance-formulas";
import { andWhere, dbDay, expenseScope, invoiceScope, type ScopeFilter } from "@/lib/finance/finance-scope";
import { bankMatchedOf, collectedDateOf } from "@/lib/finance/invoice-sheet03-model";
import { DEFAULT_COST_CENTER_CODE, type RevenueType } from "@/lib/finance/finance-catalog";
import { PNL_EXPENSE_WHERE } from "@/lib/finance/finance-scope";
import { recentMonths } from "@/lib/finance/period-lock";
import {
  FIN_MSG,
  legUnverified,
  ymd,
  type BankRow,
  type ContractRow,
  type ExpenseRow,
  type FinanceOptions,
  type FinanceViewer,
  type InvoiceRow,
  type LegRow,
  type PeriodRow,
  type VendorRow,
} from "@/lib/finance/finance-model";

// Loader Finance (OGS-69) — server-only, đọc DB rồi tính sẵn các ô tự tính (finance-formulas.ts). MỖI hàm export tự gọi
// requireFinanceView() trước khi đọc (trang gọi lại cũng rẻ — quyền cache theo request). Không phải server action (không lộ ra
// client / API / MCP).

const num = (d: Prisma.Decimal | number | null | undefined): number => (d == null ? 0 : Number(d));

const legFactSelect = {
  route: true,
  amount: true,
  date: true,
  bankTransaction: { select: { direction: true } },
} satisfies Prisma.FinInvoiceLegSelect;

const invoiceFactSelect = {
  amountExVat: true,
  vatRate: true,
  dueDate: true,
  legs: { select: legFactSelect },
} satisfies Prisma.FinInvoiceSelect;

type InvoiceFactSource = Prisma.FinInvoiceGetPayload<{ select: typeof invoiceFactSelect }>;

function factsOfInvoice(inv: InvoiceFactSource, today: Date): InvoiceFacts {
  return invoiceFacts(
    {
      amountExVat: num(inv.amountExVat),
      vatRate: num(inv.vatRate),
      dueDate: inv.dueDate,
      legs: inv.legs.map((l) => ({ route: l.route, amount: num(l.amount), bankDirection: l.bankTransaction?.direction ?? null })),
    },
    today,
  );
}

// ---------- Hợp đồng ----------

const contractInclude = {
  project: { select: { id: true, projectCode: true, name: true } },
  parentContract: { select: { code: true } },
  costCenter: { select: { code: true } },
  partnerVendor: { select: { name: true } },
  owner: { select: { name: true } },
  invoices: { select: invoiceFactSelect },
  // OGS-203: COGS của hợp đồng chỉ gồm khoản chi Ghi P&L (khoản chi cũ chưa phân loại vẫn tính).
  expenses: { where: PNL_EXPENSE_WHERE, select: { amountExVat: true } },
  annexes: { select: { invoices: { select: invoiceFactSelect } } },
} satisfies Prisma.FinContractInclude;

type ContractSource = Prisma.FinContractGetPayload<{ include: typeof contractInclude }>;

function toContractRow(c: ContractSource, today: Date): ContractRow {
  // Outstanding / Days Overdue / Payment Status của hợp đồng gồm cả hóa đơn của các phụ lục.
  const invoices = [...c.invoices, ...c.annexes.flatMap((a) => a.invoices)].map((i) => factsOfInvoice(i, today));
  const facts = contractFacts({
    valueExVat: num(c.valueExVat),
    vatRate: num(c.vatRate),
    startDate: c.startDate,
    endDate: c.endDate,
    expenses: c.expenses.map((e) => ({ amountExVat: num(e.amountExVat) })),
    invoices,
  });
  return {
    id: c.id,
    code: c.code,
    kind: c.kind,
    parentId: c.parentContractId,
    parentCode: c.parentContract?.code ?? null,
    project: c.project ? { id: c.project.id, code: c.project.projectCode, name: c.project.name } : null,
    title: c.title,
    status: c.status,
    billingFrequency: c.billingFrequency,
    revenueRecognition: c.revenueRecognition,
    signedDate: ymd(c.signedDate),
    startDate: ymd(c.startDate),
    endDate: ymd(c.endDate),
    valueExVat: num(c.valueExVat),
    vatRate: num(c.vatRate),
    costCenterId: c.costCenterId,
    costCenterCode: c.costCenter.code,
    collectionRoute: c.collectionRoute,
    partnerVendorId: c.partnerVendorId,
    partnerVendorName: c.partnerVendor?.name ?? null,
    ownerId: c.ownerId,
    ownerName: c.owner?.name ?? null,
    docUrl: c.docUrl,
    note: c.note,
    months: facts.months,
    gross: facts.gross,
    cogs: facts.cogs,
    profit: facts.profit,
    cogsRatio: facts.cogsRatio,
    received: facts.received,
    outstanding: facts.outstanding,
    daysOverdue: facts.daysOverdue,
    paymentStatus: facts.status,
  };
}

export async function loadContractRows(where: Prisma.FinContractWhereInput = {}): Promise<ContractRow[]> {
  await requireFinanceView();
  const today = vnDateOnly();
  const rows = await db.finContract.findMany({ where, include: contractInclude, orderBy: [{ createdAt: "desc" }, { code: "desc" }] });
  return rows.map((c) => toContractRow(c, today));
}

// ---------- Hóa đơn + chặng thu ----------

const invoiceInclude = {
  contract: { select: { code: true, title: true, project: { select: { id: true, projectCode: true, name: true } } } },
  customer: { select: { id: true, code: true, name: true } },
  project: { select: { id: true, projectCode: true, name: true } },
  legs: { select: legFactSelect },
} satisfies Prisma.FinInvoiceInclude;

type InvoiceSource = Prisma.FinInvoiceGetPayload<{ include: typeof invoiceInclude }>;

function toInvoiceRow(inv: InvoiceSource, today: Date): InvoiceRow {
  const f = factsOfInvoice(inv, today);
  // OGS-203: dự án lưu ở hóa đơn; hóa đơn cũ chưa lưu → dự án của hợp đồng.
  const project = inv.project ?? inv.contract?.project ?? null;
  const sheetLegs = inv.legs.map((l) => ({ route: l.route, date: ymd(l.date)!, bankDirection: l.bankTransaction?.direction ?? null }));
  return {
    id: inv.id,
    code: inv.code,
    contractId: inv.contractId,
    contractCode: inv.contract?.code ?? null,
    contractTitle: inv.contract?.title ?? null,
    customerId: inv.customerId,
    customerName: inv.customer ? `${inv.customer.code ? `${inv.customer.code} · ` : ""}${inv.customer.name}` : null,
    customerCode: inv.customer?.code ?? null,
    customerOnlyName: inv.customer?.name ?? null,
    projectId: project?.id ?? null,
    projectCode: project?.projectCode ?? null,
    projectName: project?.name ?? null,
    installment: inv.installment,
    servicePeriod: inv.servicePeriod,
    paymentMethod: inv.paymentMethod,
    invoiceNo: inv.invoiceNo,
    issueDate: ymd(inv.issueDate),
    dueDate: ymd(inv.dueDate),
    amountExVat: num(inv.amountExVat),
    vatRate: num(inv.vatRate),
    docUrl: inv.docUrl,
    note: inv.note,
    revenueType: inv.revenueType,
    gross: f.gross,
    received: f.received,
    outstanding: f.outstanding,
    daysOverdue: f.daysOverdue,
    paymentStatus: f.status,
    overReceived: f.overReceived,
    revenueRecognitionDate: ymd(inv.revenueRecognitionDate),
    dataSource: inv.dataSource,
    collectedDate: collectedDateOf(sheetLegs),
    bankMatched: bankMatchedOf(sheetLegs),
  };
}

export async function loadInvoiceRows(where: Prisma.FinInvoiceWhereInput = {}): Promise<InvoiceRow[]> {
  await requireFinanceView();
  const today = vnDateOnly();
  const rows = await db.finInvoice.findMany({ where, include: invoiceInclude, orderBy: [{ createdAt: "desc" }, { code: "desc" }] });
  return rows.map((i) => toInvoiceRow(i, today));
}

/**
 * Hóa đơn có ngày hóa đơn trong [from, to] (YYYY-MM-DD, gồm 2 đầu) — ngày + tiền trước VAT + loại doanh thu. Dùng cho mục tiêu doanh
 * thu của Tổng quan CEO (OGS-78): cộng theo kỳ đo ở src/lib/ceo/goal-business-model.ts sumRevenue (chỉ cộng loại Doanh thu — OGS-182).
 * Tự kiểm finance.view như mọi loader. Hóa đơn hiện chưa có trạng thái hủy → lấy hết.
 */
export async function loadInvoiceRevenueRows(from: string, to: string): Promise<{ issueDate: string | null; amountExVat: number; revenueType: RevenueType }[]> {
  await requireFinanceView();
  const rows = await db.finInvoice.findMany({
    where: { issueDate: { gte: new Date(`${from}T00:00:00.000Z`), lte: new Date(`${to}T00:00:00.000Z`) } },
    select: { issueDate: true, amountExVat: true, revenueType: true },
  });
  return rows.map((r) => ({ issueDate: ymd(r.issueDate), amountExVat: num(r.amountExVat), revenueType: r.revenueType }));
}

const legInclude = { bankTransaction: { select: { code: true, direction: true } } } satisfies Prisma.FinInvoiceLegInclude;
type LegSource = Prisma.FinInvoiceLegGetPayload<{ include: typeof legInclude }>;

function toLegRow(l: LegSource): LegRow {
  return {
    id: l.id,
    invoiceId: l.invoiceId,
    route: l.route,
    amount: num(l.amount),
    date: ymd(l.date)!,
    bankTransactionId: l.bankTransactionId,
    bankCode: l.bankTransaction?.code ?? null,
    docUrl: l.docUrl,
    note: l.note,
    counted: legCountsAsReceived({ route: l.route, amount: num(l.amount), bankDirection: l.bankTransaction?.direction ?? null }),
    unverified: legUnverified(l),
  };
}

// ---------- Khoản chi ----------

const expenseInclude = {
  vendor: { select: { name: true } },
  costCenter: { select: { code: true } },
  contract: { select: { code: true, project: { select: { projectCode: true, name: true } } } },
  bankTransaction: { select: { code: true } },
  category: { select: { name: true } },
  subCategory: { select: { name: true, accountCode: true, inPnl: true } },
} satisfies Prisma.FinExpenseInclude;

function toExpenseRow(e: Prisma.FinExpenseGetPayload<{ include: typeof expenseInclude }>): ExpenseRow {
  const amountExVat = num(e.amountExVat);
  const vat = num(e.vatRate);
  return {
    id: e.id,
    code: e.code,
    date: ymd(e.date)!,
    vendorId: e.vendorId,
    vendorName: e.vendor?.name ?? null,
    costCenterId: e.costCenterId,
    costCenterCode: e.costCenter?.code ?? null,
    contractId: e.contractId,
    contractCode: e.contract?.code ?? null,
    projectCode: e.contract?.project ? (e.contract.project.projectCode ?? e.contract.project.name) : null,
    description: e.description,
    amountExVat,
    vatRate: vat,
    gross: Math.round((amountExVat * (100 + vat)) / 100),
    bankTransactionId: e.bankTransactionId,
    bankCode: e.bankTransaction?.code ?? null,
    docUrl: e.docUrl,
    dueDate: ymd(e.dueDate),
    categoryId: e.categoryId,
    categoryName: e.category?.name ?? null,
    subCategoryId: e.subCategoryId,
    subCategoryName: e.subCategory?.name ?? null,
    accountCode: e.subCategory?.accountCode ?? null,
    inPnl: e.subCategory ? e.subCategory.inPnl : true,
    pitRate: e.pitRate,
    pitAmount: num(e.pitAmount),
  };
}

export async function loadExpenseRows(where: Prisma.FinExpenseWhereInput = {}): Promise<ExpenseRow[]> {
  await requireFinanceView();
  const rows = await db.finExpense.findMany({ where, include: expenseInclude, orderBy: [{ date: "desc" }, { code: "desc" }] });
  return rows.map(toExpenseRow);
}

// ---------- Giao dịch NH ----------

export async function loadBankRows(where: Prisma.FinBankTransactionWhereInput = {}): Promise<BankRow[]> {
  await requireFinanceView();
  const rows = await db.finBankTransaction.findMany({
    where,
    include: { legs: { select: { amount: true } }, _count: { select: { legs: true, expenses: true } } },
    orderBy: [{ date: "desc" }, { code: "desc" }],
  });
  return rows.map((b) => ({
    id: b.id,
    code: b.code,
    date: ymd(b.date)!,
    direction: b.direction,
    amount: num(b.amount),
    account: b.account,
    counterparty: b.counterparty,
    content: b.content,
    reference: b.reference,
    legAmount: b.legs.reduce((s, l) => s + num(l.amount), 0),
    linkCount: b._count.legs + b._count.expenses,
  }));
}

// ---------- Bank Reconciliation — bảng MAT (OGS-202) ----------

/** Trần số giao dịch NH đọc 1 lần (bảng chỉ để xem, lọc theo From–To) — vượt thì báo "còn nữa". */
export const RECON_BANK_LIMIT = 2000;

export interface ReconciliationView {
  rows: MatRow[];
  /** Số giao dịch NH trong From–To (trước khi lọc Line Status). */
  bankCount: number;
  /** Có giao dịch bị cắt bớt vì vượt RECON_BANK_LIMIT. */
  truncated: boolean;
}

/**
 * Bảng MAT dựng khi xem từ liên kết sẵn có: giao dịch NH có ngày trong From–To (như tab Bank Transactions) + chặng thu / khoản chi nối
 * vào. Amount matched: chặng thu = số tiền chặng; khoản chi = số tiền khoản chi gồm VAT. Lọc Line Status sau khi tính (theo giao dịch).
 * Quyền: finance.recon.view (requireFinanceRecon) — kiểm TRƯỚC khi đọc.
 */
export async function loadReconciliation(f: { from: string; to: string; status: LineStatus | null }): Promise<ReconciliationView> {
  await requireFinanceRecon();
  const where: Prisma.FinBankTransactionWhereInput = { date: { gte: dbDay(f.from), lte: dbDay(f.to) } };
  const [banks, bankCount] = await Promise.all([
    db.finBankTransaction.findMany({
      where,
      select: {
        id: true,
        code: true,
        amount: true,
        legs: { select: { id: true, amount: true, invoice: { select: { id: true, code: true } } }, orderBy: [{ date: "asc" }, { createdAt: "asc" }] },
        expenses: { select: { id: true, code: true, amountExVat: true, vatRate: true }, orderBy: { code: "asc" } },
      },
      orderBy: [{ date: "desc" }, { code: "desc" }],
      take: RECON_BANK_LIMIT,
    }),
    db.finBankTransaction.count({ where }),
  ]);
  const rows = buildMatRows(
    banks.map((b) => ({
      id: b.id,
      code: b.code,
      amount: num(b.amount),
      legs: b.legs.map((l) => ({ id: l.id, amount: num(l.amount), invoiceId: l.invoice.id, invoiceCode: l.invoice.code })),
      expenses: b.expenses.map((e) => ({ id: e.id, code: e.code, amount: withVat(num(e.amountExVat), num(e.vatRate)) })),
    })),
  );
  return { rows: filterMatRows(rows, f.status), bankCount, truncated: bankCount > banks.length };
}

// ---------- AR & AP Tracker — tuổi nợ (OGS-202) ----------

export interface ArApView {
  /** Ngày tính tuổi nợ (hôm nay, giờ VN) "YYYY-MM-DD". */
  asOf: string;
  /** Phải thu: hóa đơn còn nợ > 0, theo Hạn thanh toán của hóa đơn. */
  ar: AgingView;
  /** Phải trả: khoản chi chưa nối giao dịch NH chiều Ra, còn phải trả = số tiền khoản chi (gồm VAT), theo Hạn thanh toán của khoản chi. */
  ap: AgingView;
}

/** Khoản chi chưa trả = chưa nối giao dịch NH chiều Ra (chưa nối, hoặc nối nhầm giao dịch chiều Vào). */
export const UNPAID_EXPENSE_WHERE: Prisma.FinExpenseWhereInput = {
  OR: [{ bankTransactionId: null }, { bankTransaction: { is: { direction: { not: "OUT" } } } }],
};

/**
 * Tuổi nợ AR / AP tới hôm nay (giờ VN), lọc Client / Brand như các tab khác (finance-scope.ts). Còn nợ của hóa đơn = gồm VAT − Đã về OGS
 * (invoiceFacts — cùng số với tab Revenue & Invoice). Quyền: finance.recon.view (requireFinanceRecon) — kiểm TRƯỚC khi đọc.
 */
export async function loadArApAging(scope: ScopeFilter): Promise<ArApView> {
  await requireFinanceRecon();
  const today = vnDateOnly();
  const [invoices, expenses] = await Promise.all([
    db.finInvoice.findMany({
      where: andWhere<Prisma.FinInvoiceWhereInput>(invoiceScope(scope)),
      select: {
        id: true,
        code: true,
        ...invoiceFactSelect,
        contract: { select: { code: true, title: true } },
        customer: { select: { code: true, name: true } },
      },
    }),
    db.finExpense.findMany({
      where: andWhere<Prisma.FinExpenseWhereInput>(UNPAID_EXPENSE_WHERE, expenseScope(scope)),
      select: { id: true, code: true, dueDate: true, amountExVat: true, vatRate: true, description: true, vendor: { select: { name: true } } },
    }),
  ]);
  const ar = buildAging(
    invoices.map((i) => ({
      id: i.id,
      code: i.code,
      // OGS-203: hóa đơn có thể không gắn hợp đồng (chỉ có khách hàng) → nhãn theo khách hàng.
      label: i.contract
        ? `${i.contract.code} · ${i.contract.title}`
        : i.customer
          ? [i.customer.code, i.customer.name].filter(Boolean).join(" · ")
          : null,
      dueDate: i.dueDate,
      outstanding: factsOfInvoice(i, today).outstanding,
    })),
    today,
  );
  const ap = buildAging(
    expenses.map((e) => ({
      id: e.id,
      code: e.code,
      label: [e.vendor?.name, e.description.trim()].filter(Boolean).join(" · ") || null,
      dueDate: e.dueDate,
      outstanding: withVat(num(e.amountExVat), num(e.vatRate)),
    })),
    today,
  );
  return { asOf: ymd(today)!, ar, ap };
}

// ---------- Nhà cung cấp ----------

export async function loadVendorRows(): Promise<VendorRow[]> {
  await requireFinanceView();
  const rows = await db.finVendor.findMany({ include: { _count: { select: { expenses: true } } }, orderBy: { code: "asc" } });
  return rows.map((v) => ({
    id: v.id,
    code: v.code,
    name: v.name,
    taxCode: v.taxCode,
    contactName: v.contactName,
    phone: v.phone,
    email: v.email,
    note: v.note,
    active: v.active,
    expenseCount: v._count.expenses,
  }));
}

// ---------- Khóa kỳ ----------

export async function loadPeriodRows(now: Date = new Date()): Promise<PeriodRow[]> {
  await requireFinanceView();
  const months = recentMonths(now, 12);
  const locks = await db.finPeriodLock.findMany({ where: { month: { in: months } }, include: { lockedBy: { select: { name: true } } } });
  const byMonth = new Map(locks.map((l) => [l.month, l]));
  return months.map((month) => {
    const l = byMonth.get(month);
    return { month, locked: !!l, lockedAt: l ? l.lockedAt.toISOString() : null, lockedByName: l?.lockedBy?.name ?? null };
  });
}

// ---------- Lựa chọn cho form ----------

export async function loadFinanceOptions(): Promise<FinanceOptions> {
  await requireFinanceView();
  const [projects, costCenters, vendors, contracts, users, banks, customers, categories, subCategories] = await Promise.all([
    db.spaceProject.findMany({ select: { id: true, projectCode: true, name: true, space: { select: { name: true } } }, orderBy: { name: "asc" }, take: 2000 }),
    db.finCostCenter.findMany({ select: { id: true, code: true, name: true }, orderBy: { code: "asc" } }),
    db.finVendor.findMany({ select: { id: true, code: true, name: true, active: true }, orderBy: { code: "asc" } }),
    db.finContract.findMany({ select: { id: true, code: true, title: true, kind: true, projectId: true, vatRate: true }, orderBy: { code: "asc" } }),
    db.user.findMany({ where: { ...humanUserWhere(), locked: false }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.finBankTransaction.findMany({
      select: { id: true, code: true, date: true, direction: true, amount: true, counterparty: true, legs: { select: { amount: true } } },
      orderBy: [{ date: "desc" }, { code: "desc" }],
      take: 1000,
    }),
    // OGS-203: Khách hàng của form Nhập Thu (mọi khách CRM).
    db.crmCustomer.findMany({ select: { id: true, code: true, name: true }, orderBy: { name: "asc" }, take: 5000 }),
    db.finExpenseCategory.findMany({ select: { id: true, name: true }, orderBy: { sortOrder: "asc" } }),
    db.finExpenseSubCategory.findMany({
      select: { id: true, categoryId: true, name: true, accountCode: true, inPnl: true, active: true },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    }),
  ]);
  return {
    customers: customers.map((c) => ({ value: c.id, label: `${c.code ? `${c.code} · ` : ""}${c.name}` })),
    categories: categories.map((c) => ({ value: c.id, label: c.name })),
    subCategories: subCategories.map((c) => ({
      value: c.id,
      label: `${c.name} (${c.accountCode})`,
      categoryId: c.categoryId,
      accountCode: c.accountCode,
      inPnl: c.inPnl,
      active: c.active,
    })),
    projects: projects.map((p) => ({ value: p.id, label: `${p.projectCode ? `${p.projectCode} · ` : ""}${p.name} (${p.space.name})` })),
    costCenters: costCenters.map((c) => ({ value: c.id, label: `${c.code} · ${c.name}` })),
    vendors: vendors.map((v) => ({ value: v.id, label: `${v.code} · ${v.name}${v.active ? "" : " (ngừng dùng)"}` })),
    contracts: contracts.map((c) => ({ value: c.id, label: `${c.code} · ${c.title}`, kind: c.kind, projectId: c.projectId, vatRate: num(c.vatRate) })),
    users: users.map((u) => ({ value: u.id, label: u.name })),
    banks: banks.map((b) => ({
      value: b.id,
      label: `${b.code} · ${ymd(b.date)} · ${num(b.amount).toLocaleString("vi-VN")} đ${b.counterparty ? ` · ${b.counterparty}` : ""}`,
      direction: b.direction,
      amount: num(b.amount),
      legAmount: b.legs.reduce((s, l) => s + num(l.amount), 0),
    })),
    defaultCostCenterId: costCenters.find((c) => c.code === DEFAULT_COST_CENTER_CODE)?.id ?? costCenters[0]?.id ?? null,
  };
}

// ---------- Chi tiết ----------

export interface ContractDetail {
  contract: ContractRow;
  annexes: ContractRow[];
  invoices: InvoiceRow[];
  expenses: ExpenseRow[];
  viewer: FinanceViewer;
}

export async function loadContractDetail(id: string): Promise<ContractDetail> {
  const { viewer } = await requireFinanceView();
  const today = vnDateOnly();
  const c = await db.finContract.findUnique({ where: { id }, include: contractInclude });
  if (!c) throw new ActionError(FIN_MSG.notFound);
  const annexIds = (await db.finContract.findMany({ where: { parentContractId: id }, select: { id: true } })).map((a) => a.id);
  const [annexes, invoices, expenses] = await Promise.all([
    db.finContract.findMany({ where: { parentContractId: id }, include: contractInclude, orderBy: { code: "asc" } }),
    db.finInvoice.findMany({ where: { contractId: { in: [id, ...annexIds] } }, include: invoiceInclude, orderBy: [{ issueDate: "asc" }, { code: "asc" }] }),
    db.finExpense.findMany({ where: { contractId: id }, include: expenseInclude, orderBy: [{ date: "asc" }, { code: "asc" }] }),
  ]);
  return {
    contract: toContractRow(c, today),
    annexes: annexes.map((a) => toContractRow(a, today)),
    invoices: invoices.map((i) => toInvoiceRow(i, today)),
    expenses: expenses.map(toExpenseRow),
    viewer,
  };
}

export interface InvoiceDetail {
  invoice: InvoiceRow;
  legs: LegRow[];
  viewer: FinanceViewer;
}

export async function loadInvoiceDetail(id: string): Promise<InvoiceDetail> {
  const { viewer } = await requireFinanceView();
  const inv = await db.finInvoice.findUnique({ where: { id }, include: invoiceInclude });
  if (!inv) throw new ActionError(FIN_MSG.notFound);
  const legs = await db.finInvoiceLeg.findMany({ where: { invoiceId: id }, include: legInclude, orderBy: [{ date: "asc" }, { createdAt: "asc" }] });
  return { invoice: toInvoiceRow(inv, vnDateOnly()), legs: legs.map(toLegRow), viewer };
}

// ---------- Dùng chung cho tab khách (customer-finance.ts) ----------

export { contractInclude, invoiceInclude, legInclude, toContractRow, toInvoiceRow, toLegRow };
