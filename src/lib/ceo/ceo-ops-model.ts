// Tab "Điều hành" của CEO Overview (OGS-190, V6.3 CEO · 02) — luật THUẦN (không db), dùng chung trang và test (ceo-ops-model.test.ts).
// 5 thẻ: Giá trị HĐ · Đã thu · Còn phải thu · Ngân sách · Đã chi. Thẻ và danh sách mở từ thẻ đi qua CÙNG 1 hàm dựng dòng (opsRows) →
// số trên thẻ luôn = dòng Tổng của danh sách. Mọi số tiền trước VAT.
//  - Giá trị HĐ: hợp đồng + phụ lục (FinContract kind CONTRACT / ANNEX) có ngày ký trong tháng.
//  - Đã thu: chặng thu đích OGS đã nối giao dịch ngân hàng chiều Vào, ngày giao dịch trong tháng; số trước VAT theo hóa đơn
//    (tiền chặng × trước VAT / gồm VAT của hóa đơn), không lấy số tiền giao dịch.
//  - Còn phải thu: hóa đơn xuất (issueDate) đến hết tháng mà chưa thu đủ (tính các chặng đã về OGS đến hết tháng) — phần còn lại trước VAT.
//    Quá hạn: phần còn phải thu có hạn thanh toán đã qua (tháng đã qua: qua hết tháng; tháng này: trước hôm nay).
//  - Ngân sách / Đã chi (OGS-178): ngân sách đã duyệt của kỳ = tháng; Đã chi = yêu cầu chi "Được chi" của các ngân sách đó. Kỳ không có
//    ngân sách nào → "Chưa có" (không hiện 0), % "—".
// Bộ lọc Trạng thái HĐ = cột status của hợp đồng Finance (8 giá trị finance-catalog.ts). Ngân sách khớp khi dự án của ngân sách có hợp
// đồng ở trạng thái đó.
// OGS-240 — lọc theo Năm (ô Năm + ô Tháng riêng) đã thay bằng bộ chọn kỳ CHUNG của CEO Command Center (OGS-340): kỳ = Năm / Quý / Tháng /
// Từ đầu năm đến nay (?ky= + cookie — ceo-period-model.ts). Kỳ nhiều tháng = mọi tháng của kỳ:
//  - Giá trị HĐ, Đã thu: ngày ký / ngày giao dịch trong kỳ.
//  - Còn phải thu: hóa đơn xuất đến hết kỳ, chặng đã về OGS đến hết kỳ (mốc = cuối kỳ); quá hạn như theo tháng.
//  - Ngân sách: ngân sách đã duyệt của mọi tháng trong kỳ; Đã chi: yêu cầu "Được chi" của các ngân sách đó.
// Link cũ ?month=YYYY-MM / ?year=YYYY của tab → đổi sang ?ky= tương ứng (legacyOpsKy).

import { addDays, type Ymd } from "@/lib/calendar-time";
import { COMPANY_START_YEAR, clampStartMonth, selectableYears } from "@/lib/company-start";
import { CONTRACT_STATUSES, CONTRACT_STATUS_CODE, type ContractStatus } from "@/lib/finance/finance-catalog";
import { legCountsAsReceived, withVat } from "@/lib/finance/finance-formulas";

export const OPS_CARDS = ["value", "collected", "receivable", "budget", "spent"] as const;
export type OpsCard = (typeof OPS_CARDS)[number];
export const isOpsCard = (v: unknown): v is OpsCard => typeof v === "string" && (OPS_CARDS as readonly string[]).includes(v);

/** Nhãn tiếng Việt của thẻ (breadcrumb danh sách — nav-trail-model). Giao diện đọc messages components.ceo.ops.cards.<thẻ>. */
export const OPS_CARD_LABEL: Readonly<Record<OpsCard, string>> = {
  value: "Giá trị HĐ",
  collected: "Đã thu",
  receivable: "Còn phải thu",
  budget: "Ngân sách",
  spent: "Đã chi",
};

/** Tham số URL của tab Điều hành (breadcrumb OGS-63 chỉ nhớ đúng các tham số này). */
export const OPS_URL_KEYS = ["tab", "ky", "status", "card"] as const;

export type RawParams = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined): string => (Array.isArray(v) ? (v[0] ?? "") : (v ?? "")).trim();

/** Mã trạng thái HĐ trên URL (REVIEW, SIGNED…) ↔ chữ lưu ở DB. */
const STATUS_BY_CODE: ReadonlyMap<string, ContractStatus> = new Map(CONTRACT_STATUSES.map((s) => [CONTRACT_STATUS_CODE[s], s]));
export const contractStatusFromCode = (code: string): ContractStatus | null => STATUS_BY_CODE.get(code) ?? null;

/** Kỳ đang xem: khoảng ngày (gồm 2 đầu) + các tháng "YYYY-MM" của kỳ (ceoPeriodRange). Kỳ chưa bắt đầu: to < from, months rỗng. */
export interface OpsPeriod {
  from: Ymd;
  to: Ymd;
  months: readonly string[];
}

export interface OpsQuery {
  period: OpsPeriod;
  /** Giá trị ?ky= của kỳ chung (giữ trên link thẻ); null = không ghi (máy chủ lấy cookie / mặc định). */
  ky: string | null;
  /** Trạng thái HĐ (chữ DB); null = mọi trạng thái. */
  status: ContractStatus | null;
  card: OpsCard | null;
}

const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;
export const isMonth = (v: string): boolean => {
  const m = MONTH_RE.exec(v);
  return !!m && Number(m[1]) >= 2000 && Number(m[1]) <= 2100;
};

const YEAR_RE = /^\d{4}$/;
/** Kỳ "cả năm" ("YYYY") — OGS-240. */
export const isYear = (v: string): boolean => YEAR_RE.test(v) && Number(v) >= 2000 && Number(v) <= 2100;

/** "2026-12-31" → "31/12/2026". */
export const fmtYmd = (d: Ymd): string => d.split("-").reverse().join("/");

/** Ngày đầu / cuối của tháng "YYYY-MM". */
export function monthBounds(month: string): { from: Ymd; to: Ymd } {
  const y = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7));
  const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
  return { from: `${month}-01`, to: addDays(next, -1) };
}

/** Tháng cộng / trừ `delta` tháng. */
export function shiftMonth(month: string, delta: number): string {
  const idx = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + delta;
  return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, "0")}`;
}

// Ô Năm + ô Tháng riêng (OGS-240) — tab Hiệu suất công việc vẫn dùng (ceo-tasks-model.ts, ceo-period-select.tsx); tab Dòng tiền đã chuyển
// sang bộ chọn kỳ chung (OGS-340).

/** Năm của kỳ ("YYYY-MM" hoặc "YYYY"). */
export const periodYear = (period: string): string => period.slice(0, 4);

/**
 * Kỳ không trước 2026 (OGS-286 — link cũ): cả năm trước 2026 → cả năm 2026; tháng trước 01/2026 → Tháng 01/2026 (kỳ đầu tiên hợp lệ).
 * Chuỗi khác (vd "" khi breadcrumb không có hôm nay) giữ nguyên.
 */
export function clampPeriod(period: string): string {
  if (isYear(period)) return Number(period) < COMPANY_START_YEAR ? String(COMPANY_START_YEAR) : period;
  return isMonth(period) ? clampStartMonth(period) : period;
}

/**
 * Lựa chọn ô Năm: năm nay lùi tới 2 năm trước (mới nhất trước); năm đang chọn ngoài khoảng vẫn có. Không có năm trước 2026 (OGS-286),
 * kể cả năm đang chọn.
 */
export function yearOptions(today: Ymd, selected: string): string[] {
  const year = Number(today.slice(0, 4));
  const out = [year, year - 1, year - 2].map(String);
  const sel = periodYear(selected);
  if (isYear(sel) && !out.includes(sel)) out.push(sel);
  return selectableYears(out).sort().reverse();
}

/** Lựa chọn ô Tháng của năm `year`: "YYYY" (Cả năm) đứng đầu, rồi Tháng 01 → 12. */
export function monthOptions(year: string): string[] {
  return [year, ...Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, "0")}`)];
}

/** Đổi năm ở ô Năm: đang xem cả năm → cả năm mới; đang xem 1 tháng → cùng tháng của năm mới. */
export function withYear(period: string, year: string): string {
  return isYear(period) ? year : `${year}${period.slice(4)}`;
}

/** Khoảng ngày của kỳ "YYYY-MM" (tháng) hoặc "YYYY" (cả năm) — tab Hiệu suất công việc vẫn dùng ô Tháng riêng (ceo-tasks-server.ts). */
export function periodBounds(period: string): { from: Ymd; to: Ymd } {
  return isYear(period) ? { from: `${period}-01-01`, to: `${period}-12-31` } : monthBounds(period);
}

/** Kỳ của 1 tháng "YYYY-MM" hoặc cả năm "YYYY" (dựng kỳ trong test / link cũ). */
export function opsPeriodOf(period: string): OpsPeriod {
  const months = isYear(period) ? Array.from({ length: 12 }, (_, i) => `${period}-${String(i + 1).padStart(2, "0")}`) : [period];
  return { ...periodBounds(period), months };
}

/** Link cũ của tab (OGS-190 / OGS-240): ?month=YYYY-MM → kỳ Tháng, ?year=YYYY → kỳ Năm (giá trị ?ky= cùng dạng); không có → null. */
export function legacyOpsKy(params: RawParams): string | null {
  const month = first(params.month);
  if (isMonth(month)) return month;
  const year = first(params.year);
  return isYear(year) ? year : null;
}

/** Đọc URL: kỳ do trang truyền vào (bộ chọn kỳ chung); trạng thái lạ → mọi trạng thái; thẻ lạ → không mở danh sách. */
export function parseOpsQuery(params: RawParams, period: OpsPeriod, ky: string | null): OpsQuery {
  const card = first(params.card);
  return { period, ky, status: contractStatusFromCode(first(params.status)), card: isOpsCard(card) ? card : null };
}

/** Link tab Dòng tiền & Công nợ (?tab=cash) giữ kỳ chung (?ky=) + trạng thái (+ thẻ). */
export function opsHref(q: { ky: string | null; status: ContractStatus | null; card?: OpsCard | null }): string {
  const sp = new URLSearchParams({ tab: "cash" });
  if (q.ky) sp.set("ky", q.ky);
  if (q.status) sp.set("status", CONTRACT_STATUS_CODE[q.status]);
  if (q.card) sp.set("card", q.card);
  return `/ceo?${sp.toString()}`;
}

// ---------- Dữ liệu đầu vào (đã đọc từ DB) ----------

export interface OpsContractFact {
  id: string;
  code: string;
  title: string;
  /** CONTRACT | ANNEX. */
  kind: string;
  status: string;
  signedYmd: Ymd | null;
  valueExVat: number;
}

export interface OpsLegFact {
  id: string;
  route: string;
  /** Tiền chặng (gồm VAT như hóa đơn). */
  amount: number;
  /** Chiều giao dịch ngân hàng đã nối; null = chưa nối. */
  bankDirection: string | null;
  bankYmd: Ymd | null;
  bankCode: string | null;
}

export interface OpsInvoiceFact {
  id: string;
  code: string;
  contractCode: string;
  contractStatus: string;
  issueYmd: Ymd | null;
  dueYmd: Ymd | null;
  amountExVat: number;
  vatRate: number;
  legs: readonly OpsLegFact[];
}

export interface OpsSpendFact {
  id: string;
  item: string;
  amount: number;
  /** APPROVED (Được chi) | BLOCKED | OVER_LIMIT. */
  result: string;
  decidedYmd: Ymd;
  requesterName: string | null;
}

export interface OpsBudgetFact {
  id: string;
  /** "YYYY-MM". */
  period: string;
  /** DRAFT | SUBMITTED | APPROVED. */
  status: string;
  amountLimit: number;
  projectName: string;
  brandName: string;
  customerName: string | null;
  /** Link hồ sơ khách (nơi xem ngân sách của nhãn); null = không mở được. */
  href: string | null;
  /** Trạng thái các hợp đồng Finance của dự án (hợp đồng thuộc dự án + hợp đồng đã cấp dự án). */
  contractStatuses: readonly string[];
  spends: readonly OpsSpendFact[];
}

export interface OpsFacts {
  contracts: readonly OpsContractFact[];
  invoices: readonly OpsInvoiceFact[];
  budgets: readonly OpsBudgetFact[];
}

// ---------- Dòng danh sách ----------

export interface ValueRow {
  id: string;
  code: string;
  title: string;
  kind: string;
  status: string;
  signedYmd: Ymd | null;
  amount: number;
  href: string;
}

export interface CollectedRow {
  /** id chặng thu. */
  id: string;
  invoiceCode: string;
  contractCode: string;
  bankCode: string | null;
  bankYmd: Ymd | null;
  /** Tiền chặng gồm VAT (để đối chiếu). */
  gross: number;
  /** Trước VAT — số cộng vào thẻ. */
  amount: number;
  href: string;
}

export interface ReceivableRow {
  id: string;
  code: string;
  contractCode: string;
  issueYmd: Ymd | null;
  dueYmd: Ymd | null;
  /** Phần chưa thu, trước VAT. */
  amount: number;
  overdue: boolean;
  href: string;
}

export interface BudgetRow {
  id: string;
  projectName: string;
  brandName: string;
  customerName: string | null;
  amount: number;
  href: string | null;
}

export interface SpentRow {
  id: string;
  item: string;
  projectName: string;
  requesterName: string | null;
  decidedYmd: Ymd;
  amount: number;
  href: string | null;
}

export type OpsRows =
  | { card: "value"; rows: ValueRow[] }
  | { card: "collected"; rows: CollectedRow[] }
  | { card: "receivable"; rows: ReceivableRow[] }
  | { card: "budget"; rows: BudgetRow[] }
  | { card: "spent"; rows: SpentRow[] };

const contractHref = (id: string) => `/finance/contracts/${id}`;
const invoiceHref = (id: string) => `/finance/invoices/${id}`;

const matchesStatus = (filter: ContractStatus | null, status: string): boolean => filter === null || status === filter;
const inRange = (d: Ymd | null, from: Ymd, to: Ymd): d is Ymd => d !== null && d >= from && d <= to;

/** Tiền chặng (gồm VAT) → trước VAT theo hóa đơn. Hóa đơn 0 đồng → 0. */
export function legExVat(legAmount: number, invoice: Pick<OpsInvoiceFact, "amountExVat" | "vatRate">): number {
  const gross = withVat(invoice.amountExVat, invoice.vatRate);
  return gross > 0 ? Math.round((legAmount * invoice.amountExVat) / gross) : 0;
}

const legReceived = (l: OpsLegFact) => legCountsAsReceived({ route: l.route, amount: l.amount, bankDirection: l.bankDirection });

/** Ngày dùng để xét quá hạn: tháng đã qua → hết tháng (hạn ≤ ngày cuối tháng là quá hạn); tháng này / sau → hạn trước hôm nay. */
export function overdueCutoff(monthEnd: Ymd, today: Ymd): Ymd {
  return monthEnd < today ? addDays(monthEnd, 1) : today;
}

function valueRows(facts: OpsFacts, q: OpsQuery): ValueRow[] {
  const { from, to } = q.period;
  return facts.contracts
    .filter((c) => inRange(c.signedYmd, from, to) && matchesStatus(q.status, c.status))
    .map((c) => ({ id: c.id, code: c.code, title: c.title, kind: c.kind, status: c.status, signedYmd: c.signedYmd, amount: c.valueExVat, href: contractHref(c.id) }))
    .sort((a, b) => (a.signedYmd ?? "").localeCompare(b.signedYmd ?? "") || a.code.localeCompare(b.code));
}

function collectedRows(facts: OpsFacts, q: OpsQuery): CollectedRow[] {
  const { from, to } = q.period;
  const out: CollectedRow[] = [];
  for (const inv of facts.invoices) {
    if (!matchesStatus(q.status, inv.contractStatus)) continue;
    for (const l of inv.legs) {
      if (!legReceived(l) || !inRange(l.bankYmd, from, to)) continue;
      out.push({
        id: l.id,
        invoiceCode: inv.code,
        contractCode: inv.contractCode,
        bankCode: l.bankCode,
        bankYmd: l.bankYmd,
        gross: l.amount,
        amount: legExVat(l.amount, inv),
        href: invoiceHref(inv.id),
      });
    }
  }
  return out.sort((a, b) => (a.bankYmd ?? "").localeCompare(b.bankYmd ?? "") || a.invoiceCode.localeCompare(b.invoiceCode) || a.id.localeCompare(b.id));
}

function receivableRows(facts: OpsFacts, q: OpsQuery, today: Ymd): ReceivableRow[] {
  const { to } = q.period;
  const cutoff = overdueCutoff(to, today);
  const out: ReceivableRow[] = [];
  for (const inv of facts.invoices) {
    if (!matchesStatus(q.status, inv.contractStatus) || inv.issueYmd === null || inv.issueYmd > to) continue;
    const gross = withVat(inv.amountExVat, inv.vatRate);
    if (gross <= 0) continue;
    const received = inv.legs.reduce((s, l) => (legReceived(l) && l.bankYmd !== null && l.bankYmd <= to ? s + l.amount : s), 0);
    const outstanding = gross - received;
    if (outstanding <= 0) continue;
    out.push({
      id: inv.id,
      code: inv.code,
      contractCode: inv.contractCode,
      issueYmd: inv.issueYmd,
      dueYmd: inv.dueYmd,
      amount: Math.round((outstanding * inv.amountExVat) / gross),
      overdue: inv.dueYmd !== null && inv.dueYmd < cutoff,
      href: invoiceHref(inv.id),
    });
  }
  return out.sort((a, b) => (a.dueYmd ?? "9999").localeCompare(b.dueYmd ?? "9999") || a.code.localeCompare(b.code));
}

/** Ngân sách đã duyệt của mọi tháng trong kỳ, khớp bộ lọc trạng thái HĐ (qua hợp đồng của dự án). Biểu đồ Ngân sách / Đã chi dùng chung. */
export function budgetsInScope(facts: Pick<OpsFacts, "budgets">, q: Pick<OpsQuery, "period" | "status">): OpsBudgetFact[] {
  return facts.budgets.filter(
    (b) => q.period.months.includes(b.period) && b.status === "APPROVED" && (q.status === null || b.contractStatuses.includes(q.status)),
  );
}

function budgetRows(facts: OpsFacts, q: OpsQuery): BudgetRow[] {
  return budgetsInScope(facts, q)
    .map((b) => ({ id: b.id, projectName: b.projectName, brandName: b.brandName, customerName: b.customerName, amount: b.amountLimit, href: b.href }))
    .sort((a, b) => (a.customerName ?? "").localeCompare(b.customerName ?? "", "vi") || a.projectName.localeCompare(b.projectName, "vi") || a.id.localeCompare(b.id));
}

function spentRows(facts: OpsFacts, q: OpsQuery): SpentRow[] {
  const out: SpentRow[] = [];
  for (const b of budgetsInScope(facts, q)) {
    for (const s of b.spends) {
      if (s.result !== "APPROVED") continue;
      out.push({ id: s.id, item: s.item, projectName: b.projectName, requesterName: s.requesterName, decidedYmd: s.decidedYmd, amount: s.amount, href: b.href });
    }
  }
  return out.sort((a, b) => a.decidedYmd.localeCompare(b.decidedYmd) || a.id.localeCompare(b.id));
}

/** HÀM CHUNG: dòng của 1 thẻ (thẻ cộng `amount` các dòng này). */
export function opsRows(card: OpsCard, facts: OpsFacts, q: OpsQuery, today: Ymd): OpsRows {
  switch (card) {
    case "value":
      return { card, rows: valueRows(facts, q) };
    case "collected":
      return { card, rows: collectedRows(facts, q) };
    case "receivable":
      return { card, rows: receivableRows(facts, q, today) };
    case "budget":
      return { card, rows: budgetRows(facts, q) };
    case "spent":
      return { card, rows: spentRows(facts, q) };
  }
}

export const sumAmount = (rows: readonly { amount: number }[]): number => rows.reduce((s, r) => s + r.amount, 0);

/** Tỉ lệ; mẫu số 0 → null (hiện "—", không chia cho 0). */
export const ratioOf = (part: number | null, whole: number | null): number | null =>
  part === null || whole === null || whole <= 0 ? null : part / whole;

export interface OpsSummary {
  value: number;
  collected: number;
  /** Đã thu / Giá trị HĐ; null khi Giá trị HĐ = 0. */
  collectedRatio: number | null;
  receivable: number;
  /** null = "Chưa có" (kỳ không có ngân sách đã duyệt nào). */
  budget: number | null;
  spent: number | null;
  /** Đã chi / Ngân sách; null → "—". */
  spentRatio: number | null;
  /** Số hợp đồng / phụ lục khớp bộ lọc (dòng của thẻ Giá trị HĐ). */
  contractCount: number;
  annexCount: number;
  /** Phần Còn phải thu đã quá hạn. */
  overdue: { amount: number; count: number };
}

/** 5 thẻ + dòng số hợp đồng + tổng quá hạn — cộng từ đúng các dòng của opsRows. */
export function buildOpsSummary(facts: OpsFacts, q: OpsQuery, today: Ymd): OpsSummary {
  const value = valueRows(facts, q);
  const collected = sumAmount(collectedRows(facts, q));
  const receivable = receivableRows(facts, q, today);
  const budgets = budgetsInScope(facts, q);
  const hasBudget = budgets.length > 0;
  const budget = hasBudget ? sumAmount(budgetRows(facts, q)) : null;
  const spent = hasBudget ? sumAmount(spentRows(facts, q)) : null;
  const overdueRows = receivable.filter((r) => r.overdue);
  const valueTotal = sumAmount(value);
  return {
    value: valueTotal,
    collected,
    collectedRatio: ratioOf(collected, valueTotal),
    receivable: sumAmount(receivable),
    budget,
    spent,
    spentRatio: ratioOf(spent, budget),
    contractCount: value.filter((r) => r.kind !== "ANNEX").length,
    annexCount: value.filter((r) => r.kind === "ANNEX").length,
    overdue: { amount: sumAmount(overdueRows), count: overdueRows.length },
  };
}

/** Câu ghi chú công nợ Anna duyệt (21/12) — giao diện đọc messages components.ceo.ops.debtNote (chữ giống hệt). */
export const OPS_DEBT_NOTE = "Còn phải thu là phần đã xuất hóa đơn chưa thu. Phần chưa xuất hóa đơn không tính vào công nợ.";
