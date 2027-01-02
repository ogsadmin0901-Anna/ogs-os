import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { requireFinanceView } from "@/lib/finance/finance-access";
import { ymd } from "@/lib/finance/finance-model";
import { dbDay } from "@/lib/finance/finance-scope";
import {
  depositFlowKindOf,
  depositFlowOfTxn,
  isDepositKind,
  isDepositStatus,
  planDepositSync,
  type DepositFlowTxn,
  type DepositRow,
  type DepositSyncPlan,
  type DepositTxnOption,
  type DepositValueLike,
  type SyncTxn,
  type UnmatchedCloseTxn,
} from "@/lib/finance/deposit-model";
import { isCapitalTxn, type CapitalTxn } from "@/lib/finance/capital-model";

// OGS-449 — đọc / ghi DB cho sổ Tiền gửi & CCTG (luật: deposit-model.ts). server-only, KHÔNG tự kiểm quyền — nơi gọi đã kiểm (finance.view
// để đọc; finance.manage / finance.bank.sheet để ghi). Không ghi số tiền / nội dung giao dịch vào log.

type Tx = Prisma.TransactionClient;

const num = (d: Prisma.Decimal | number | null | undefined): number => (d == null ? 0 : Number(d));
const numOrNull = (d: Prisma.Decimal | null | undefined): number | null => (d == null ? null : Number(d));

/** Lọc thô ở DB: giao dịch có phân loại dòng tiền (lọc chính xác — không dấu, NFC / NFD — bằng depositFlowKindOf). */
const CATEGORY_HINT: Prisma.FinBankTransactionWhereInput = { cashflowCategory: { not: null } };

/**
 * Lãi sheet 03 của giao dịch tất toán: Σ dòng khớp INV (bảng A) tới hóa đơn Thu nhập tài chính trên chính giao dịch; không có → Σ hóa đơn Thu
 * nhập tài chính cùng ngày, chỉ khi ngày đó có đúng 1 giao dịch tất toán (không chắc thì bỏ, để trống). Không tìm được → null.
 */
async function closeInterestLookup(tx: Tx, closes: readonly { id: string; date: string }[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (closes.length === 0) return out;
  const matches = await tx.finBankMatch.findMany({
    where: { bankTransactionId: { in: closes.map((c) => c.id) }, docType: "INV", invoice: { revenueType: "FINANCIAL_INCOME" } },
    select: { bankTransactionId: true, amount: true },
  });
  for (const m of matches) out.set(m.bankTransactionId, (out.get(m.bankTransactionId) ?? 0) + num(m.amount));
  const perDay = new Map<string, string[]>();
  for (const c of closes) perDay.set(c.date, [...(perDay.get(c.date) ?? []), c.id]);
  const lonely = [...perDay].filter(([, ids]) => ids.length === 1 && !out.has(ids[0]));
  if (lonely.length > 0) {
    const invoices = await tx.finInvoice.findMany({
      where: { revenueType: "FINANCIAL_INCOME", issueDate: { in: lonely.map(([d]) => dbDay(d)) } },
      select: { issueDate: true, amountExVat: true },
    });
    for (const [day, [id]] of lonely) {
      const hits = invoices.filter((i) => ymd(i.issueDate) === day);
      if (hits.length > 0) out.set(id, hits.reduce((s, i) => s + num(i.amountExVat), 0));
    }
  }
  return out;
}

/**
 * Đồng bộ sổ tiền gửi từ MỌI giao dịch NH có phân loại tiền gửi (gọi trong giao dịch DB sau khi nhập sheet 05 / sao kê, thêm / sửa giao
 * dịch). Chạy lại không tạo trùng (mỗi giao dịch gắn tối đa 1 khoản — khoá unique ở DB chặn thêm lần nữa).
 */
export async function syncDepositsFromBank(tx: Tx, userId: string | null): Promise<DepositSyncPlan> {
  const [rawTxns, deposits] = await Promise.all([
    tx.finBankTransaction.findMany({
      where: CATEGORY_HINT,
      select: { id: true, code: true, date: true, direction: true, amount: true, account: true, counterAccount: true, counterparty: true, content: true, cashflowCategory: true },
    }),
    tx.finDeposit.findMany({
      select: { id: true, kind: true, number: true, status: true, openDate: true, principal: true, interestReceived: true, openTxnId: true, closeTxnId: true, closedDate: true },
    }),
  ]);
  const txns = rawTxns
    .filter((t) => depositFlowKindOf(t.cashflowCategory) !== null)
    .map((t) => ({ ...t, date: ymd(t.date)!, amount: num(t.amount) }));
  const closes = txns.filter((t) => depositFlowOfTxn(t) === "CLOSE");
  const interest = await closeInterestLookup(tx, closes);
  const plan = planDepositSync(
    txns.map((t): SyncTxn => ({ ...t, interest: interest.get(t.id) ?? null })),
    deposits.map((d) => ({
      id: d.id,
      kind: isDepositKind(d.kind) ? d.kind : "SAVINGS",
      number: d.number,
      status: isDepositStatus(d.status) ? d.status : "HOLDING",
      openDate: ymd(d.openDate),
      principal: numOrNull(d.principal),
      interestReceived: num(d.interestReceived),
      openTxnId: d.openTxnId,
      closeTxnId: d.closeTxnId,
      closedDate: ymd(d.closedDate),
    })),
  );
  const day = (s: string | null | undefined) => (s === undefined ? undefined : s === null ? null : dbDay(s));
  if (plan.creates.length > 0) {
    await tx.finDeposit.createMany({
      data: plan.creates.map((c) => ({
        kind: c.kind,
        number: c.number,
        status: c.status,
        openDate: day(c.openDate),
        principal: c.principal,
        interestReceived: c.interestReceived,
        closedDate: day(c.closedDate),
        openTxnId: c.openTxnId,
        closeTxnId: c.closeTxnId,
        createdById: userId,
      })),
    });
  }
  for (const u of plan.updates) {
    const { openDate, closedDate, ...rest } = u.data;
    await tx.finDeposit.update({ where: { id: u.id }, data: { ...rest, openDate: day(openDate), closedDate: day(closedDate) } });
  }
  return plan;
}

const TXN_REF = { select: { id: true, code: true, date: true, amount: true } } as const;
const refOf = (t: { id: string; code: string; date: Date; amount: Prisma.Decimal } | null) => (t ? { id: t.id, code: t.code, date: ymd(t.date)!, amount: num(t.amount) } : null);

/** Mọi khoản (danh sách tab Ngân hàng → Tiền gửi & CCTG). */
export async function loadDepositRows(): Promise<DepositRow[]> {
  const rows = await db.finDeposit.findMany({
    include: { openTxn: TXN_REF, closeTxn: TXN_REF },
    orderBy: [{ openDate: "desc" }, { createdAt: "asc" }],
    take: 2000,
  });
  return rows.map((d) => ({
    id: d.id,
    kind: isDepositKind(d.kind) ? d.kind : "SAVINGS",
    number: d.number,
    status: isDepositStatus(d.status) ? d.status : "HOLDING",
    openDate: ymd(d.openDate),
    termMonths: d.termMonths,
    maturityDate: ymd(d.maturityDate),
    principal: numOrNull(d.principal),
    faceValue: numOrNull(d.faceValue),
    interestReceived: num(d.interestReceived),
    closedDate: ymd(d.closedDate),
    note: d.note,
    openTxn: refOf(d.openTxn),
    closeTxn: refOf(d.closeTxn),
  }));
}

/** Giao dịch "Tất toán tiền gửi" (chiều Vào) chưa gắn khoản nào — "Chưa ghép". */
export async function loadUnmatchedCloseTxns(): Promise<UnmatchedCloseTxn[]> {
  const rows = await db.finBankTransaction.findMany({
    where: { AND: [CATEGORY_HINT, { depositClosed: { is: null } }, { depositOpened: { is: null } }, { direction: "IN" }] },
    select: { id: true, code: true, date: true, amount: true, content: true, cashflowCategory: true, direction: true },
    orderBy: [{ date: "desc" }, { code: "desc" }],
  });
  return rows.filter((t) => depositFlowOfTxn(t) === "CLOSE").map((t) => ({ id: t.id, code: t.code, date: ymd(t.date)!, amount: num(t.amount), content: t.content }));
}

/** Phần khoản cần cho 4 ô (Tổng quan, file xuất). */
export async function loadDepositValues(): Promise<DepositValueLike[]> {
  const rows = await db.finDeposit.findMany({ select: { kind: true, status: true, openDate: true, closedDate: true, principal: true, faceValue: true } });
  return rows.map((d) => ({
    kind: isDepositKind(d.kind) ? d.kind : "SAVINGS",
    status: isDepositStatus(d.status) ? d.status : "HOLDING",
    openDate: ymd(d.openDate),
    closedDate: ymd(d.closedDate),
    principal: numOrNull(d.principal),
    faceValue: numOrNull(d.faceValue),
  }));
}

/** Giao dịch NH có phân loại tiền gửi trong [from, to] — tách khỏi Thu / Chi thực tế. */
export async function loadDepositFlowTxns(from: string, to: string): Promise<DepositFlowTxn[]> {
  const rows = await db.finBankTransaction.findMany({
    where: { AND: [CATEGORY_HINT, { date: { gte: dbDay(from), lte: dbDay(to) } }] },
    select: { date: true, direction: true, amount: true, cashflowCategory: true },
  });
  return rows.map((t) => ({ date: ymd(t.date)!, direction: t.direction, amount: num(t.amount), cashflowCategory: t.cashflowCategory })).filter((t) => depositFlowOfTxn(t) !== null);
}

/** OGS-449: các đợt góp vốn (giao dịch NH "Góp vốn", chiều Vào) có ngày ≤ `to` (bỏ trống = mọi ngày), ngày tăng dần. */
export async function loadCapitalTxns(to?: string): Promise<CapitalTxn[]> {
  const rows = await db.finBankTransaction.findMany({
    where: { AND: [CATEGORY_HINT, { direction: "IN" }, to ? { date: { lte: dbDay(to) } } : {}] },
    select: { id: true, code: true, date: true, amount: true, direction: true, cashflowCategory: true, counterparty: true, content: true },
    orderBy: [{ date: "asc" }, { code: "asc" }],
  });
  return rows.map((t) => ({ ...t, date: ymd(t.date)!, amount: num(t.amount) })).filter(isCapitalTxn);
}

/** Giao dịch chọn được ở form Thêm / Sửa khoản: mở = "Gửi tiền có kỳ hạn" chiều Ra; tất toán = "Tất toán tiền gửi" chiều Vào. */
export async function loadDepositTxnOptions(): Promise<{ open: DepositTxnOption[]; close: DepositTxnOption[] }> {
  const rows = await db.finBankTransaction.findMany({
    where: CATEGORY_HINT,
    select: {
      id: true,
      code: true,
      date: true,
      amount: true,
      content: true,
      cashflowCategory: true,
      direction: true,
      depositOpened: { select: { id: true } },
      depositClosed: { select: { id: true } },
    },
    orderBy: [{ date: "desc" }, { code: "desc" }],
  });
  const open: DepositTxnOption[] = [];
  const close: DepositTxnOption[] = [];
  for (const t of rows) {
    const k = depositFlowOfTxn(t);
    if (!k) continue;
    const o = { id: t.id, code: t.code, date: ymd(t.date)!, amount: num(t.amount), content: t.content, depositId: t.depositOpened?.id ?? t.depositClosed?.id ?? null };
    (k === "OPEN" ? open : close).push(o);
  }
  return { open, close };
}

/** OGS-449: dữ liệu sub-tab Tiền gửi & CCTG. Tự kiểm finance.view; lựa chọn giao dịch của form chỉ nạp khi được sửa (finance.manage). */
export interface DepositTabData {
  rows: DepositRow[];
  /** Các đợt góp vốn (mọi ngày) — ô Vốn góp của tab (lũy kế / trong kỳ tính ở màn theo kỳ đang chọn). */
  capital: CapitalTxn[];
  unmatched: UnmatchedCloseTxn[];
  options: { open: DepositTxnOption[]; close: DepositTxnOption[] } | null;
}

export async function loadDepositTabData(withOptions: boolean): Promise<DepositTabData> {
  await requireFinanceView();
  const [rows, unmatched, options, capital] = await Promise.all([
    loadDepositRows(),
    loadUnmatchedCloseTxns(),
    withOptions ? loadDepositTxnOptions() : Promise.resolve(null),
    loadCapitalTxns(),
  ]);
  return { rows, unmatched, options, capital };
}
