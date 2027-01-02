// OGS-438 — Nhật ký xoá chứng từ Tài chính (Anna chốt 02/01/2027, D6 TASK-0527 phương án A: xoá vẫn là xoá hẳn, nhưng ghi lại). THUẦN — test:
// fin-delete-log-model.test.ts. Phần đọc DB + ghi: fin-delete-log-server.ts; màn CEO: /finance/deleted-log.
//
// Luật:
//  - Mỗi lần bấm xoá thành công = ĐÚNG 1 dòng audit_log: action = FIN_DELETE_ACTION, entity_type = loại chứng từ (FIN_DELETE_ENTITY), entity_id
//    = id chứng từ, actor_id = người xoá, created_at = lúc xoá. Cột before = FinDeleteSnapshot (nội dung cũ đủ để nhập lại bằng tay).
//  - Phần bị xoá / đổi kéo theo (dòng khớp cũ, đợt thu tự tạo, đợt chi bị xoá mềm theo, liên kết bị gỡ) nằm trong snapshot.cascade — không ghi
//    dòng riêng (G1).
//  - Ghi trong CÙNG giao dịch với lệnh xoá, SAU mọi bước kiểm chặn: xoá bị chặn → không có dòng; ghi lỗi → không xoá.
//  - Số tiền / ngày lưu dạng người đọc được ("12.000.000 ₫", "02/01/2027"); giá trị danh mục lưu chữ tiếng Việt (như dữ liệu Tài chính).
//  - Chỉ CEO xem (đủ cả lương, số tài khoản — G2). Mọi chỗ khác đọc audit_log phải bỏ các dòng này (finDeleteAuditHiddenWhere /
//    isFinDeleteAuditRow — đang dùng ở src/lib/audit/audit-history.ts).
//  - Khoá trường (SnapField.k) dịch ở messages components.finance.deleteLog.field.<k> (FIN_DELETE_FIELD_KEYS — test kiểm đủ khoá).

import { BANK_DIRECTION_LABEL, COLLECTION_ROUTE_LABEL, CONTRACT_KIND_LABEL, LEG_ROUTE_LABEL, REVENUE_TYPE_LABEL } from "@/lib/finance/finance-catalog";
import { withVat } from "@/lib/finance/finance-formulas";
import { expensePayableOf } from "@/lib/finance/expense-tab-model";

/** Giá trị nhận diện riêng của nhật ký xoá Tài chính (cột audit_log.action). */
export const FIN_DELETE_ACTION = "finance.delete";

export const FIN_DELETE_KINDS = ["invoice", "invoice_leg", "expense", "expense_payment", "bank_txn", "bank_match", "vendor", "contract"] as const;
export type FinDeleteKind = (typeof FIN_DELETE_KINDS)[number];

/** Loại chứng từ → audit_log.entity_type (tên bảng). */
export const FIN_DELETE_ENTITY: Record<FinDeleteKind, string> = {
  invoice: "fin_invoice",
  invoice_leg: "fin_invoice_leg",
  expense: "fin_expense",
  expense_payment: "fin_expense_payment",
  bank_txn: "fin_bank_txn",
  bank_match: "fin_bank_match",
  vendor: "fin_vendor",
  contract: "fin_contract",
};

export const isFinDeleteKind = (v: unknown): v is FinDeleteKind => typeof v === "string" && (FIN_DELETE_KINDS as readonly string[]).includes(v);

export function kindOfEntity(entityType: string): FinDeleteKind | null {
  return FIN_DELETE_KINDS.find((k) => FIN_DELETE_ENTITY[k] === entityType) ?? null;
}

// ---------- Lọc khỏi các chỗ đọc audit_log khác (AC6) ----------

/** Dòng audit_log này là nhật ký xoá Tài chính (chỉ CEO xem ở /finance/deleted-log). */
export const isFinDeleteAuditRow = (row: { action: string }): boolean => row.action === FIN_DELETE_ACTION;

/** Điều kiện Prisma (audit_log) bỏ dòng nhật ký xoá Tài chính — mọi chỗ đọc audit_log khác ghép vào AND. */
export const finDeleteAuditHiddenWhere = () => ({ NOT: { action: FIN_DELETE_ACTION } });

// ---------- Nội dung cũ (cột before) ----------

/** 1 dòng "nhãn : giá trị" — k = khoá trường (dịch ở màn), v = giá trị đã định dạng. */
export interface SnapField {
  k: string;
  v: string;
}

/** Danh sách đi kèm chứng từ (khoản chi: lịch sử duyệt, các đợt chi). */
export interface SnapList {
  key: "approvals" | "payments";
  rows: SnapField[][];
}

/** deleted = xoá hẳn theo; soft_deleted = xoá mềm theo (đợt chi); unlinked = chỉ gỡ liên kết với giao dịch NH. */
export type CascadeEffect = "deleted" | "soft_deleted" | "unlinked";

export interface SnapCascade {
  kind: FinDeleteKind;
  code: string | null;
  effect: CascadeEffect;
  fields: SnapField[];
}

export interface FinDeleteSnapshot {
  v: 1;
  kind: FinDeleteKind;
  /** Mã chứng từ (INV-…, EXP-…, BNK-…, MAT-…, VEN…, CON…); chặng thu / đợt chi không có mã riêng → null. */
  code: string | null;
  /** Tóm tắt 1 dòng cho danh sách (số tiền / tên). */
  summary: string;
  /** Người xoá lúc ghi — vẫn hiện được khi tài khoản sau này bị xoá / khoá. */
  actor: { name: string | null; username: string | null } | null;
  fields: SnapField[];
  lists: SnapList[];
  cascade: SnapCascade[];
}

/** Mọi khoá trường có thể xuất hiện (màn dịch theo danh sách này — test kiểm messages có đủ). */
export const FIN_DELETE_FIELD_KEYS = [
  "code",
  "invoiceNo",
  "invoice",
  "customer",
  "contract",
  "project",
  "revenueType",
  "paymentMethod",
  "installment",
  "servicePeriod",
  "issueDate",
  "dueDate",
  "revenueRecognitionDate",
  "amountExVat",
  "vatRate",
  "vatAmount",
  "amountGross",
  "route",
  "amount",
  "date",
  "bankTxn",
  "expense",
  "vendor",
  "costCenter",
  "category",
  "subCategory",
  "accountCode",
  "description",
  "pitRate",
  "pitAmount",
  "pitWithheld",
  "fxFeePct",
  "fxFeeAmount",
  "payable",
  "approvalStatus",
  "approvedBy",
  "approvedAt",
  "rejectReason",
  "accountOverride",
  "excludeFromPnl",
  "foApprovalStatus",
  "paidDate",
  "status",
  "deletedAt",
  "deletedBy",
  "at",
  "action",
  "by",
  "direction",
  "account",
  "counterparty",
  "counterBank",
  "counterAccount",
  "content",
  "reference",
  "txnTime",
  "fee",
  "feeVat",
  "statementBalance",
  "cashflowCategory",
  "reviewFlag",
  "sourceFile",
  "docType",
  "docCode",
  "matchSource",
  "name",
  "taxCode",
  "contactName",
  "phone",
  "email",
  "active",
  "kind",
  "title",
  "parentContract",
  "billingFrequency",
  "revenueRecognition",
  "signedDate",
  "startDate",
  "endDate",
  "valueExVat",
  "valueGross",
  "collectionRoute",
  "partnerVendor",
  "owner",
  "signedFileUrl",
  "signedAt",
  "docUrl",
  "note",
  "dataSource",
  "sourceContractCode",
  "createdBy",
  "createdAt",
] as const;
export type FinDeleteFieldKey = (typeof FIN_DELETE_FIELD_KEYS)[number];

// ---------- Định dạng (giá trị lưu dạng người đọc được) ----------

type Num = number | string | { toString(): string } | null | undefined;

/** Decimal / chuỗi / số → số; trống → null. */
export function num(v: Num): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(typeof v === "object" ? v.toString() : v);
  return Number.isFinite(n) ? n : null;
}

const pad = (n: number) => String(n).padStart(2, "0");

/** 12000000 → "12.000.000 ₫". */
export function money(v: Num): string | null {
  const n = num(v);
  if (n === null) return null;
  const sign = n < 0 ? "-" : "";
  return `${sign}${Math.abs(Math.round(n))
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ".")} ₫`;
}

/** 10 → "10%"; 7.5 → "7,5%". */
export function percent(v: Num): string | null {
  const n = num(v);
  if (n === null) return null;
  return `${String(Math.round(n * 10000) / 10000).replace(".", ",")}%`;
}

/** Cột @db.Date (nửa đêm UTC) → "dd/mm/yyyy". */
export function day(d: Date | null | undefined): string | null {
  if (!d) return null;
  return `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
}

/** Thời điểm (Timestamptz) → "dd/mm/yyyy hh:mm" giờ Việt Nam. */
export function moment(d: Date | null | undefined): string | null {
  if (!d) return null;
  const vn = new Date(d.getTime() + 7 * 60 * 60 * 1000);
  return `${pad(vn.getUTCDate())}/${pad(vn.getUTCMonth() + 1)}/${vn.getUTCFullYear()} ${pad(vn.getUTCHours())}:${pad(vn.getUTCMinutes())}`;
}

/** "Tên (MÃ)" — thiếu 1 trong 2 thì hiện cái còn lại. */
export function named(name: string | null | undefined, code: string | null | undefined): string | null {
  const n = name?.trim() || null;
  const c = code?.trim() || null;
  if (n && c) return `${n} (${c})`;
  return n ?? c;
}

const yesNo = (b: boolean | null | undefined): string | null => (b === null || b === undefined ? null : b ? "Có" : "Không");
const label = (map: Record<string, string>, v: string | null | undefined): string | null => (v ? (map[v] ?? v) : null);

/** Chuỗi dài (ghi chú) giữ tối đa 4000 ký tự — đủ để nhập lại, không phình dòng nhật ký. */
const MAX_TEXT = 4000;
const clip = (s: string) => (s.length > MAX_TEXT ? `${s.slice(0, MAX_TEXT)}…` : s);

/** Cặp [khoá, giá trị] → SnapField[]; bỏ ô trống (null / ""), giữ số 0. */
export function fieldsOf(pairs: readonly (readonly [FinDeleteFieldKey, string | null | undefined])[]): SnapField[] {
  const out: SnapField[] = [];
  for (const [k, v] of pairs) {
    if (v === null || v === undefined) continue;
    const s = String(v).trim();
    if (s) out.push({ k, v: clip(s) });
  }
  return out;
}

// Chữ của giá trị danh mục (dữ liệu lưu trong nhật ký — cùng chữ với màn Tài chính).
export const PAYMENT_METHOD_TEXT: Record<string, string> = {
  TRANSFER: "Chuyển khoản",
  OFFSET: "Cấn trừ",
  ACCEPTANCE_DEDUCTION: "Giảm trừ theo nghiệm thu",
  DEPOSIT: "Đặt cọc",
};
export const APPROVAL_STATUS_TEXT: Record<string, string> = { CHO_DUYET: "Chờ duyệt", DA_DUYET: "Đã duyệt", TU_CHOI: "Từ chối" };
export const APPROVAL_ACTION_TEXT: Record<string, string> = {
  TAO: "Tạo khoản chi (chờ duyệt)",
  GUI_DUYET: "Gửi duyệt lại",
  DUYET: "CEO duyệt",
  TU_CHOI: "CEO từ chối",
  SUA_TIEN: "Sửa số tiền — chờ duyệt lại",
  THEM_DOT_CHI: "Thêm đợt chi",
  XOA_DOT_CHI: "Xoá đợt chi",
};
const MATCH_SOURCE_TEXT: Record<string, string> = { MANUAL: "Thủ công", LEGACY: "OS (cũ)" };

// ---------- Dữ liệu vào (đã đọc từ DB — server dựng, test dựng tay) ----------

type Ref = { name?: string | null; code?: string | null } | null | undefined;
type Person = { name: string | null } | null | undefined;

export interface InvoiceFacts {
  code: string;
  invoiceNo: string | null;
  customer: Ref;
  contract: { code: string; title: string | null } | null;
  project: Ref;
  revenueType: string | null;
  paymentMethod: string | null;
  installment: string | null;
  servicePeriod: string | null;
  issueDate: Date | null;
  dueDate: Date | null;
  revenueRecognitionDate: Date | null;
  amountExVat: Num;
  vatRate: Num;
  docUrl: string | null;
  note: string | null;
  dataSource: string | null;
  sourceContractCode: string | null;
  createdBy: Person;
  createdAt: Date | null;
}

function invoiceMoney(inv: { amountExVat: Num; vatRate: Num }) {
  const ex = num(inv.amountExVat) ?? 0;
  const rate = num(inv.vatRate) ?? 0;
  const gross = withVat(ex, rate);
  return { ex, rate, gross, vat: gross - ex };
}

export function invoiceFields(inv: InvoiceFacts): SnapField[] {
  const m = invoiceMoney(inv);
  return fieldsOf([
    ["code", inv.code],
    ["invoiceNo", inv.invoiceNo],
    ["customer", named(inv.customer?.name, inv.customer?.code)],
    ["contract", inv.contract ? named(inv.contract.title, inv.contract.code) : null],
    ["project", named(inv.project?.name, inv.project?.code)],
    ["revenueType", label(REVENUE_TYPE_LABEL, inv.revenueType)],
    ["paymentMethod", label(PAYMENT_METHOD_TEXT, inv.paymentMethod)],
    ["installment", inv.installment],
    ["servicePeriod", inv.servicePeriod],
    ["issueDate", day(inv.issueDate)],
    ["dueDate", day(inv.dueDate)],
    ["revenueRecognitionDate", day(inv.revenueRecognitionDate)],
    ["amountExVat", money(m.ex)],
    ["vatRate", percent(m.rate)],
    ["vatAmount", money(m.vat)],
    ["amountGross", money(m.gross)],
    ["docUrl", inv.docUrl],
    ["note", inv.note],
    ["dataSource", inv.dataSource],
    ["sourceContractCode", inv.sourceContractCode],
    ["createdBy", inv.createdBy?.name],
    ["createdAt", moment(inv.createdAt)],
  ]);
}

export function invoiceSummary(inv: InvoiceFacts): string {
  return joinSummary([money(invoiceMoney(inv).gross), inv.customer?.name]);
}

export interface LegFacts {
  invoiceCode: string | null;
  customerName?: string | null;
  route: string;
  amount: Num;
  date: Date | null;
  bankCode: string | null;
  docUrl: string | null;
  note: string | null;
  createdBy: Person;
  createdAt: Date | null;
}

export function legFields(leg: LegFacts): SnapField[] {
  return fieldsOf([
    ["invoice", leg.invoiceCode],
    ["customer", leg.customerName],
    ["route", label(LEG_ROUTE_LABEL, leg.route)],
    ["amount", money(leg.amount)],
    ["date", day(leg.date)],
    ["bankTxn", leg.bankCode],
    ["docUrl", leg.docUrl],
    ["note", leg.note],
    ["createdBy", leg.createdBy?.name],
    ["createdAt", moment(leg.createdAt)],
  ]);
}

export const legSummary = (leg: LegFacts): string => joinSummary([money(leg.amount), leg.invoiceCode, leg.customerName]);

export interface MatchFacts {
  code: string;
  bankCode: string | null;
  docType: string;
  docCode: string;
  amount: Num;
  source: string;
  note: string | null;
  createdBy: Person;
  createdAt: Date | null;
}

export function matchFields(mt: MatchFacts): SnapField[] {
  return fieldsOf([
    ["code", mt.code],
    ["bankTxn", mt.bankCode],
    ["docType", mt.docType],
    ["docCode", mt.docCode],
    ["amount", money(mt.amount)],
    ["matchSource", label(MATCH_SOURCE_TEXT, mt.source)],
    ["note", mt.note],
    ["createdBy", mt.createdBy?.name],
    ["createdAt", moment(mt.createdAt)],
  ]);
}

export const matchSummary = (mt: MatchFacts): string => joinSummary([money(mt.amount), mt.bankCode, mt.docCode]);

export interface PaymentFacts {
  expenseCode: string | null;
  amount: Num;
  paidDate: Date | null;
  note: string | null;
  bankCode: string | null;
  matchCode: string | null;
  createdBy: Person;
  createdAt: Date | null;
  deletedAt: Date | null;
  deletedBy: Person;
}

export function paymentFields(p: PaymentFacts): SnapField[] {
  return fieldsOf([
    ["expense", p.expenseCode],
    ["amount", money(p.amount)],
    ["paidDate", day(p.paidDate)],
    ["bankTxn", p.bankCode],
    ["docCode", p.matchCode],
    ["note", p.note],
    ["status", p.deletedAt ? "Đã xoá (xoá mềm)" : "Đang tính"],
    ["deletedAt", moment(p.deletedAt)],
    ["deletedBy", p.deletedBy?.name],
    ["createdBy", p.createdBy?.name],
    ["createdAt", moment(p.createdAt)],
  ]);
}

export const paymentSummary = (p: PaymentFacts): string => joinSummary([money(p.amount), p.expenseCode, p.bankCode]);

export interface ApprovalFacts {
  at: Date | null;
  action: string;
  by: Person;
  note: string | null;
}

export function approvalFields(a: ApprovalFacts): SnapField[] {
  return fieldsOf([
    ["at", moment(a.at)],
    ["action", label(APPROVAL_ACTION_TEXT, a.action)],
    ["by", a.by?.name],
    ["note", a.note],
  ]);
}

export interface ExpenseFacts {
  code: string;
  date: Date | null;
  vendor: Ref;
  costCenter: Ref;
  contract: Ref;
  project: Ref;
  category: Ref;
  subCategory: { name?: string | null; accountCode?: string | null } | null | undefined;
  description: string | null;
  amountExVat: Num;
  vatRate: Num;
  pitRate: Num;
  pitAmount: Num;
  pitWithheld: Num;
  fxFeePct: Num;
  fxFeeAmount: Num;
  dueDate: Date | null;
  bankCode: string | null;
  docUrl: string | null;
  approvalStatus: string | null;
  approvedBy: Person;
  approvedAt: Date | null;
  rejectReason: string | null;
  accountOverride: string | null;
  excludeFromPnl: boolean | null;
  foApprovalStatus: string | null;
  dataSource: string | null;
  createdBy: Person;
  createdAt: Date | null;
}

function expenseMoney(e: ExpenseFacts) {
  const ex = num(e.amountExVat) ?? 0;
  const rate = num(e.vatRate) ?? 0;
  const gross = withVat(ex, rate);
  const payable = expensePayableOf({ amountExVat: ex, vatRate: rate, pitWithheld: num(e.pitWithheld), fxFeeAmount: num(e.fxFeeAmount) });
  return { ex, rate, gross, vat: gross - ex, payable };
}

export function expenseFields(e: ExpenseFacts): SnapField[] {
  const m = expenseMoney(e);
  return fieldsOf([
    ["code", e.code],
    ["date", day(e.date)],
    ["vendor", named(e.vendor?.name, e.vendor?.code)],
    ["category", e.category?.name],
    ["subCategory", e.subCategory?.name],
    ["accountCode", e.subCategory?.accountCode],
    ["costCenter", named(e.costCenter?.name, e.costCenter?.code)],
    ["contract", named(e.contract?.name, e.contract?.code)],
    ["project", named(e.project?.name, e.project?.code)],
    ["description", e.description],
    ["amountExVat", money(m.ex)],
    ["vatRate", percent(m.rate)],
    ["vatAmount", money(m.vat)],
    ["amountGross", money(m.gross)],
    ["pitRate", percent(e.pitRate)],
    ["pitAmount", money(e.pitAmount)],
    ["pitWithheld", money(e.pitWithheld)],
    ["fxFeePct", percent(e.fxFeePct)],
    ["fxFeeAmount", money(e.fxFeeAmount)],
    ["payable", money(m.payable)],
    ["dueDate", day(e.dueDate)],
    ["bankTxn", e.bankCode],
    ["approvalStatus", label(APPROVAL_STATUS_TEXT, e.approvalStatus)],
    ["approvedBy", e.approvedBy?.name],
    ["approvedAt", moment(e.approvedAt)],
    ["rejectReason", e.rejectReason],
    ["accountOverride", e.accountOverride],
    ["excludeFromPnl", e.excludeFromPnl ? yesNo(true) : null],
    ["foApprovalStatus", e.foApprovalStatus],
    ["docUrl", e.docUrl],
    ["dataSource", e.dataSource],
    ["createdBy", e.createdBy?.name],
    ["createdAt", moment(e.createdAt)],
  ]);
}

export const expenseSummary = (e: ExpenseFacts): string => joinSummary([money(expenseMoney(e).payable), e.vendor?.name, e.description]);

export interface BankFacts {
  code: string;
  date: Date | null;
  direction: string;
  amount: Num;
  account: string | null;
  counterparty: string | null;
  counterBank: string | null;
  counterAccount: string | null;
  content: string | null;
  reference: string | null;
  txnTime: string | null;
  fee: Num;
  feeVat: Num;
  statementBalance: Num;
  cashflowCategory: string | null;
  reviewFlag: string | null;
  note: string | null;
  sourceFile: string | null;
  createdBy: Person;
  createdAt: Date | null;
}

export function bankFields(b: BankFacts): SnapField[] {
  return fieldsOf([
    ["code", b.code],
    ["date", day(b.date)],
    ["txnTime", b.txnTime],
    ["direction", label(BANK_DIRECTION_LABEL, b.direction)],
    ["amount", money(b.amount)],
    ["account", b.account],
    ["counterparty", b.counterparty],
    ["counterBank", b.counterBank],
    ["counterAccount", b.counterAccount],
    ["content", b.content],
    ["reference", b.reference],
    ["fee", money(b.fee)],
    ["feeVat", money(b.feeVat)],
    ["statementBalance", money(b.statementBalance)],
    ["cashflowCategory", b.cashflowCategory],
    ["reviewFlag", b.reviewFlag],
    ["note", b.note],
    ["sourceFile", b.sourceFile],
    ["createdBy", b.createdBy?.name],
    ["createdAt", moment(b.createdAt)],
  ]);
}

export const bankSummary = (b: BankFacts): string =>
  joinSummary([`${label(BANK_DIRECTION_LABEL, b.direction) ?? ""} ${money(b.amount) ?? ""}`.trim(), b.counterparty, b.content]);

export interface VendorFacts {
  code: string;
  name: string;
  taxCode: string | null;
  contactName: string | null;
  phone: string | null;
  email: string | null;
  note: string | null;
  active: boolean | null;
  createdBy: Person;
  createdAt: Date | null;
}

export function vendorFields(v: VendorFacts): SnapField[] {
  return fieldsOf([
    ["code", v.code],
    ["name", v.name],
    ["taxCode", v.taxCode],
    ["contactName", v.contactName],
    ["phone", v.phone],
    ["email", v.email],
    ["active", yesNo(v.active)],
    ["note", v.note],
    ["createdBy", v.createdBy?.name],
    ["createdAt", moment(v.createdAt)],
  ]);
}

export const vendorSummary = (v: VendorFacts): string => joinSummary([v.name, v.taxCode]);

export interface ContractFacts {
  code: string;
  kind: string;
  title: string;
  parentCode: string | null;
  project: Ref;
  status: string | null;
  billingFrequency: string | null;
  revenueRecognition: string | null;
  signedDate: Date | null;
  startDate: Date | null;
  endDate: Date | null;
  valueExVat: Num;
  vatRate: Num;
  costCenter: Ref;
  collectionRoute: string | null;
  partnerVendor: Ref;
  owner: Person;
  docUrl: string | null;
  signedFileUrl: string | null;
  signedAt: Date | null;
  note: string | null;
  createdBy: Person;
  createdAt: Date | null;
}

export function contractFields(c: ContractFacts): SnapField[] {
  const ex = num(c.valueExVat) ?? 0;
  const rate = num(c.vatRate) ?? 0;
  return fieldsOf([
    ["code", c.code],
    ["kind", label(CONTRACT_KIND_LABEL, c.kind)],
    ["title", c.title],
    ["parentContract", c.parentCode],
    ["project", named(c.project?.name, c.project?.code)],
    ["status", c.status],
    ["billingFrequency", c.billingFrequency],
    ["revenueRecognition", c.revenueRecognition],
    ["signedDate", day(c.signedDate)],
    ["startDate", day(c.startDate)],
    ["endDate", day(c.endDate)],
    ["valueExVat", money(ex)],
    ["vatRate", percent(rate)],
    ["valueGross", money(withVat(ex, rate))],
    ["costCenter", named(c.costCenter?.name, c.costCenter?.code)],
    ["collectionRoute", label(COLLECTION_ROUTE_LABEL, c.collectionRoute)],
    ["partnerVendor", named(c.partnerVendor?.name, c.partnerVendor?.code)],
    ["owner", c.owner?.name],
    ["docUrl", c.docUrl],
    ["signedFileUrl", c.signedFileUrl],
    ["signedAt", moment(c.signedAt)],
    ["note", c.note],
    ["createdBy", c.createdBy?.name],
    ["createdAt", moment(c.createdAt)],
  ]);
}

export const contractSummary = (c: ContractFacts): string => joinSummary([c.title, money(num(c.valueExVat))]);

function joinSummary(parts: readonly (string | null | undefined)[]): string {
  const s = parts
    .map((p) => p?.trim())
    .filter((p): p is string => !!p)
    .join(" · ");
  return s.length > 200 ? `${s.slice(0, 200)}…` : s;
}

/** Dựng snapshot (chưa có người xoá — hàm ghi điền). */
export function makeSnapshot(input: {
  kind: FinDeleteKind;
  code: string | null;
  summary: string;
  fields: SnapField[];
  lists?: SnapList[];
  cascade?: SnapCascade[];
}): FinDeleteSnapshot {
  return {
    v: 1,
    kind: input.kind,
    code: input.code,
    summary: input.summary,
    actor: null,
    fields: input.fields,
    lists: (input.lists ?? []).filter((l) => l.rows.length > 0),
    cascade: input.cascade ?? [],
  };
}

// ---------- Đọc lại (màn CEO) ----------

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const strOrNull = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

function parseFields(v: unknown): SnapField[] {
  if (!Array.isArray(v)) return [];
  return v.filter((f): f is SnapField => isObj(f) && typeof f.k === "string" && typeof f.v === "string").map((f) => ({ k: f.k, v: f.v }));
}

const CASCADE_EFFECTS: readonly CascadeEffect[] = ["deleted", "soft_deleted", "unlinked"];

/** Cột before → snapshot (phòng dữ liệu hỏng: trường lạ bị bỏ, không ném lỗi). Không phải snapshot → null. */
export function parseSnapshot(before: unknown): FinDeleteSnapshot | null {
  if (!isObj(before) || before.v !== 1 || !isFinDeleteKind(before.kind)) return null;
  const actor = isObj(before.actor) ? { name: strOrNull(before.actor.name), username: strOrNull(before.actor.username) } : null;
  const lists: SnapList[] = Array.isArray(before.lists)
    ? before.lists
        .filter((l): l is Record<string, unknown> => isObj(l) && (l.key === "approvals" || l.key === "payments") && Array.isArray(l.rows))
        .map((l) => ({ key: l.key as SnapList["key"], rows: (l.rows as unknown[]).map(parseFields) }))
    : [];
  const cascade: SnapCascade[] = Array.isArray(before.cascade)
    ? before.cascade
        .filter((c): c is Record<string, unknown> => isObj(c) && isFinDeleteKind(c.kind))
        .map((c) => ({
          kind: c.kind as FinDeleteKind,
          code: strOrNull(c.code),
          effect: CASCADE_EFFECTS.includes(c.effect as CascadeEffect) ? (c.effect as CascadeEffect) : "deleted",
          fields: parseFields(c.fields),
        }))
    : [];
  return {
    v: 1,
    kind: before.kind,
    code: strOrNull(before.code),
    summary: typeof before.summary === "string" ? before.summary : "",
    actor,
    fields: parseFields(before.fields),
    lists,
    cascade,
  };
}

// ---------- Bộ lọc + phân trang của màn ----------

export const FIN_DELETE_PAGE_SIZE = 20;

export interface FinDeleteLogFilters {
  /** "YYYY-MM-DD" (giờ Việt Nam) hoặc null. */
  from: string | null;
  to: string | null;
  kind: FinDeleteKind | null;
  actor: string | null;
  /** Từ 1. */
  page: number;
}

const YMD = /^\d{4}-\d{2}-\d{2}$/;
const validYmd = (v: unknown): string | null => {
  if (typeof v !== "string" || !YMD.test(v)) return null;
  const d = new Date(`${v}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v ? null : v;
};
const ID = /^[a-z0-9]{1,30}$/i;

/** Tham số URL / input action → bộ lọc sạch (giá trị lạ bị bỏ). Từ > Đến → đổi chỗ. */
export function parseFinDeleteLogFilters(raw: Record<string, unknown> | null | undefined): FinDeleteLogFilters {
  const p = raw ?? {};
  let from = validYmd(p.from);
  let to = validYmd(p.to);
  if (from && to && from > to) [from, to] = [to, from];
  const page = Number.parseInt(String(p.page ?? "1"), 10);
  return {
    from,
    to,
    kind: isFinDeleteKind(p.kind) ? p.kind : null,
    actor: typeof p.actor === "string" && ID.test(p.actor) ? p.actor : null,
    page: Number.isFinite(page) && page >= 1 && page <= 100_000 ? page : 1,
  };
}

/** Bộ lọc → điều kiện Prisma (audit_log). Ngày tính theo giờ Việt Nam; Đến = hết ngày đó. */
export function finDeleteLogWhere(f: FinDeleteLogFilters) {
  const createdAt: { gte?: Date; lt?: Date } = {};
  if (f.from) createdAt.gte = new Date(`${f.from}T00:00:00+07:00`);
  if (f.to) createdAt.lt = new Date(new Date(`${f.to}T00:00:00+07:00`).getTime() + 24 * 60 * 60 * 1000);
  return {
    action: FIN_DELETE_ACTION,
    ...(f.kind ? { entityType: FIN_DELETE_ENTITY[f.kind] } : {}),
    ...(f.actor ? { actorId: f.actor } : {}),
    ...(createdAt.gte || createdAt.lt ? { createdAt } : {}),
  };
}

export function pageCountOf(total: number, size = FIN_DELETE_PAGE_SIZE): number {
  return Math.max(1, Math.ceil(total / size));
}

/** Đường dẫn trang với bộ lọc (bỏ tham số trống / trang 1). */
export function finDeleteLogHref(f: FinDeleteLogFilters, changes: Partial<FinDeleteLogFilters> = {}): string {
  const next = { ...f, ...changes };
  const q = new URLSearchParams();
  if (next.from) q.set("from", next.from);
  if (next.to) q.set("to", next.to);
  if (next.kind) q.set("kind", next.kind);
  if (next.actor) q.set("actor", next.actor);
  if (next.page > 1) q.set("page", String(next.page));
  const s = q.toString();
  return s ? `/finance/deleted-log?${s}` : "/finance/deleted-log";
}
