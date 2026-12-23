import { z } from "zod";
import { ActionError } from "@/lib/action-error";
import { parseDateOnly } from "@/lib/date-only";
import {
  BANK_DIRECTIONS,
  BILLING_FREQUENCIES,
  COLLECTION_ROUTES,
  CONTRACT_KINDS,
  CONTRACT_STATUSES,
  DEFAULT_REVENUE_TYPE,
  LEG_ROUTES,
  REVENUE_RECOGNITIONS,
  REVENUE_TYPES,
  legReachesOgs,
  type RevenueType,
} from "@/lib/finance/finance-catalog";
import type { PaymentStatus } from "@/lib/finance/finance-formulas";

// Kiểu dữ liệu + câu báo + kiểm dữ liệu gửi lên các action Finance (OGS-69). THUẦN — server parse lại mọi thứ, không tin client.
// Test: finance-model.test.ts.

export const FIN_MSG = {
  forbidden: "Bạn không có quyền Finance",
  notFound: "Không tìm thấy bản ghi Finance",
  annexOfAnnex: "Không tạo được Phụ lục của một Phụ lục — chọn hợp đồng gốc",
  annexNeedsParent: "Phụ lục phải chọn hợp đồng gốc",
  annexNeedsProject: "Chưa chọn Dự án",
  annexProjectMismatch: "Hợp đồng gốc phải cùng dự án với phụ lục",
  annexSelfParent: "Hợp đồng gốc không được là chính nó",
  contractHasAnnexes: "Hợp đồng đang có phụ lục — không đổi được sang Phụ lục hay đổi dự án",
  partnerRequired: "Thu qua đối tác phải chọn đối tác (nhà cung cấp)",
  endBeforeStart: "Ngày kết thúc phải từ ngày bắt đầu trở đi",
  dueBeforeIssue: "Hạn thanh toán phải từ ngày xuất hóa đơn trở đi",
  bankNotForLeg: "Chỉ chặng có đích là OGS mới nối được giao dịch ngân hàng",
  bankMustBeIn: "Chặng thu chỉ nối được giao dịch ngân hàng chiều Vào",
  bankMustBeOut: "Khoản chi chỉ nối được giao dịch ngân hàng chiều Ra",
  bankOverLinked: "Tổng tiền các chặng nối vào giao dịch ngân hàng này vượt số tiền của giao dịch",
  bankAmountBelowLinked: "Số tiền giao dịch nhỏ hơn tổng các chặng thu đã nối — gỡ bớt chặng trước",
  bankDirectionLinked: "Giao dịch đang được chặng thu / khoản chi nối tới — không đổi chiều được",
  overReceived: "Tổng các chặng về OGS đang vượt số tiền gồm VAT của hóa đơn (đã lưu)",
  deleteContract: "Không xóa được: hợp đồng còn hóa đơn, phụ lục hoặc khoản chi gắn vào",
  deleteInvoice: "Không xóa được: hóa đơn còn chặng thu",
  deleteBank: "Không xóa được: giao dịch đã được chặng thu hoặc khoản chi nối tới",
  deleteVendor: "Không xóa được: nhà cung cấp đã có khoản chi hoặc là đối tác của hợp đồng",
  monthInvalid: "Kỳ không hợp lệ",
  alreadyLocked: "Kỳ này đã chốt",
  notLocked: "Kỳ này đang mở",
} as const;

export interface FinanceViewer {
  userId: string;
  /** finance.view (hoặc finance.manage). */
  canView: boolean;
  canManage: boolean;
}

// ---------- Dữ liệu cho màn hình (đã tính sẵn, tiền = number, ngày = "YYYY-MM-DD") ----------

export interface ProjectRef {
  id: string;
  code: string | null;
  name: string;
}

export interface ContractRow {
  id: string;
  code: string;
  kind: string;
  parentId: string | null;
  parentCode: string | null;
  project: ProjectRef | null;
  title: string;
  status: string;
  billingFrequency: string;
  revenueRecognition: string | null;
  signedDate: string | null;
  startDate: string | null;
  endDate: string | null;
  valueExVat: number;
  vatRate: number;
  costCenterId: string;
  costCenterCode: string;
  collectionRoute: string;
  partnerVendorId: string | null;
  partnerVendorName: string | null;
  ownerId: string | null;
  ownerName: string | null;
  docUrl: string | null;
  note: string | null;
  months: number | null;
  gross: number;
  cogs: number;
  profit: number;
  cogsRatio: number | null;
  received: number;
  outstanding: number;
  daysOverdue: number;
  paymentStatus: PaymentStatus;
}

export interface InvoiceRow {
  id: string;
  code: string;
  contractId: string;
  contractCode: string;
  contractTitle: string;
  invoiceNo: string | null;
  issueDate: string | null;
  dueDate: string | null;
  amountExVat: number;
  vatRate: number;
  docUrl: string | null;
  note: string | null;
  /** OGS-182: Loại doanh thu — chỉ "REVENUE" cộng vào Doanh thu ghi nhận / KPI. */
  revenueType: RevenueType;
  gross: number;
  received: number;
  outstanding: number;
  daysOverdue: number;
  paymentStatus: PaymentStatus;
  overReceived: boolean;
}

export interface LegRow {
  id: string;
  invoiceId: string;
  route: string;
  amount: number;
  date: string;
  bankTransactionId: string | null;
  bankCode: string | null;
  docUrl: string | null;
  note: string | null;
  /** Được tính vào "Đã về OGS". */
  counted: boolean;
  unverified: boolean;
}

export interface ExpenseRow {
  id: string;
  code: string;
  date: string;
  vendorId: string | null;
  vendorName: string | null;
  /** null = thiếu Cost Center (chỉ dữ liệu giả / import — OGS-85); form vẫn bắt buộc chọn khi lưu. */
  costCenterId: string | null;
  costCenterCode: string | null;
  contractId: string | null;
  contractCode: string | null;
  description: string;
  amountExVat: number;
  vatRate: number;
  gross: number;
  bankTransactionId: string | null;
  bankCode: string | null;
  docUrl: string | null;
  /** OGS-202: Hạn thanh toán (Payment Due Date) "YYYY-MM-DD" — không bắt buộc. */
  dueDate: string | null;
}

export interface BankRow {
  id: string;
  code: string;
  date: string;
  direction: string;
  amount: number;
  account: string | null;
  counterparty: string | null;
  content: string | null;
  reference: string | null;
  /** Tổng tiền các chặng thu đã nối. */
  legAmount: number;
  /** Số chặng thu + khoản chi đang nối. */
  linkCount: number;
}

export interface VendorRow {
  id: string;
  code: string;
  name: string;
  taxCode: string | null;
  contactName: string | null;
  phone: string | null;
  email: string | null;
  note: string | null;
  active: boolean;
  expenseCount: number;
}

export interface PeriodRow {
  month: string;
  locked: boolean;
  lockedAt: string | null;
  lockedByName: string | null;
}

/** 1 dòng nhật ký chốt / mở kỳ (OGS-85). */
export interface PeriodLogRow {
  id: string;
  month: string;
  /** LOCK | UNLOCK. */
  action: string;
  reason: string | null;
  actorName: string;
  /** ISO. */
  createdAt: string;
}

export interface Option {
  value: string;
  label: string;
}

export interface ContractOption extends Option {
  kind: string;
  projectId: string | null;
  vatRate: number;
}

export interface BankOption extends Option {
  direction: string;
  amount: number;
  /** Tổng chặng thu đã nối (không kể chặng đang sửa). */
  legAmount: number;
}

export interface FinanceOptions {
  projects: Option[];
  costCenters: Option[];
  vendors: Option[];
  contracts: ContractOption[];
  users: Option[];
  banks: BankOption[];
  defaultCostCenterId: string | null;
}

// ---------- "Chưa xác minh" (tab Hợp đồng & Thanh toán của khách — FIN-02) ----------

/** Hợp đồng / hóa đơn thiếu chứng từ (docUrl). */
export function docMissing(docUrl: string | null | undefined): boolean {
  return !docUrl || !docUrl.trim();
}

/** Chặng thiếu chứng từ, hoặc chặng có đích OGS mà chưa nối BNK. */
export function legUnverified(leg: { route: string; docUrl: string | null; bankTransactionId: string | null }): boolean {
  return docMissing(leg.docUrl) || (legReachesOgs(leg.route) && !leg.bankTransactionId);
}

// ---------- Kiểm dữ liệu gửi lên ----------

const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;
export const MAX_MONEY = 1_000_000_000_000_000; // 10^15 VND

const optionalId = z
  .string()
  .nullish()
  .transform((v) => (v ? v : null))
  .refine((v) => v === null || ID_RE.test(v), "Mã không hợp lệ");
const requiredId = (label: string) => z.string({ error: `Chưa chọn ${label}` }).regex(ID_RE, `Chưa chọn ${label}`);

/** Chữ tuỳ chọn: bỏ khoảng trắng 2 đầu, rỗng → null. */
const text = (max: number, label: string) =>
  z
    .string()
    .max(max * 2)
    .nullish()
    .transform((v) => (v ?? "").trim())
    .refine((v) => v.length <= max, `${label} tối đa ${max} ký tự`)
    .transform((v) => (v ? v : null));

const requiredText = (max: number, label: string) =>
  z
    .string({ error: `${label} bắt buộc` })
    .transform((v) => v.trim())
    .refine((v) => v.length > 0, `${label} bắt buộc`)
    .refine((v) => v.length <= max, `${label} tối đa ${max} ký tự`);

const docUrl = text(1000, "Link chứng từ").refine((v) => v === null || /^https?:\/\/\S+$/i.test(v), "Link chứng từ phải bắt đầu bằng http:// hoặc https://");

/** Tiền VND: số nguyên ≥ 0. */
const money = (label: string) =>
  z
    .number({ error: `${label} phải là số` })
    .int(`${label} phải là số nguyên (đồng)`)
    .min(0, `${label} không được âm`)
    .max(MAX_MONEY, `${label} quá lớn`);

/** VAT%: 0–100, tối đa 2 số lẻ. */
const vatRate = z
  .number({ error: "VAT% phải là số" })
  .min(0, "VAT% không được âm")
  .max(100, "VAT% tối đa 100")
  .refine((v) => Math.round(v * 100) / 100 === v, "VAT% tối đa 2 số lẻ");

const optionalDay = (label: string) =>
  z
    .string()
    .nullish()
    .transform((v, ctx): Date | null => {
      if (!v) return null;
      const d = parseDateOnly(v);
      if (!d) {
        ctx.addIssue({ code: "custom", message: `${label} không hợp lệ` });
        return z.NEVER;
      }
      return d;
    });

const requiredDay = (label: string) =>
  z.string({ error: `${label} bắt buộc` }).transform((v, ctx): Date => {
    const d = parseDateOnly(v);
    if (!d) {
      ctx.addIssue({ code: "custom", message: v ? `${label} không hợp lệ` : `${label} bắt buộc` });
      return z.NEVER;
    }
    return d;
  });

const oneOf = <T extends string>(list: readonly T[], label: string) =>
  z.string({ error: `Chưa chọn ${label}` }).refine((v): v is T => (list as readonly string[]).includes(v), `${label} không hợp lệ`) as unknown as z.ZodType<T>;

const optionalOneOf = <T extends string>(list: readonly T[], label: string) =>
  z
    .string()
    .nullish()
    .transform((v) => (v ? v : null))
    .refine((v) => v === null || (list as readonly string[]).includes(v), `${label} không hợp lệ`) as unknown as z.ZodType<T | null>;

export const vendorSchema = z.object({
  name: requiredText(200, "Tên nhà cung cấp"),
  taxCode: text(30, "Mã số thuế"),
  contactName: text(120, "Người liên hệ"),
  phone: text(30, "Điện thoại"),
  email: text(200, "Email").refine((v) => v === null || /^\S+@\S+\.\S+$/.test(v), "Email không hợp lệ"),
  note: text(2000, "Ghi chú"),
  active: z.boolean().default(true),
});
export type VendorInput = z.infer<typeof vendorSchema>;

export const contractSchema = z
  .object({
    kind: oneOf(CONTRACT_KINDS, "Loại HĐ"),
    parentContractId: optionalId,
    // OGS-177: hợp đồng ký trước, Cấp PRJ sau → Hợp đồng được để trống dự án; Phụ lục cũ (CON###) vẫn bắt buộc (cùng dự án với gốc).
    projectId: optionalId,
    title: requiredText(300, "Tên hợp đồng"),
    status: oneOf(CONTRACT_STATUSES, "Contract Status"),
    billingFrequency: oneOf(BILLING_FREQUENCIES, "Billing Frequency"),
    revenueRecognition: optionalOneOf(REVENUE_RECOGNITIONS, "Revenue Recognition"),
    signedDate: optionalDay("Ngày ký"),
    startDate: optionalDay("Ngày bắt đầu"),
    endDate: optionalDay("Ngày kết thúc"),
    valueExVat: money("Giá trị trước VAT"),
    vatRate,
    costCenterId: requiredId("Cost Center"),
    collectionRoute: oneOf(COLLECTION_ROUTES, "Đường thu"),
    partnerVendorId: optionalId,
    ownerId: optionalId,
    docUrl,
    note: text(4000, "Ghi chú"),
  })
  .superRefine((v, ctx) => {
    if (v.kind === "ANNEX" && !v.parentContractId) ctx.addIssue({ code: "custom", message: FIN_MSG.annexNeedsParent, path: ["parentContractId"] });
    if (v.kind === "ANNEX" && !v.projectId) ctx.addIssue({ code: "custom", message: FIN_MSG.annexNeedsProject, path: ["projectId"] });
    if (v.collectionRoute === "PARTNER" && !v.partnerVendorId) ctx.addIssue({ code: "custom", message: FIN_MSG.partnerRequired, path: ["partnerVendorId"] });
    if (v.startDate && v.endDate && v.endDate < v.startDate) ctx.addIssue({ code: "custom", message: FIN_MSG.endBeforeStart, path: ["endDate"] });
  })
  .transform((v) => ({
    ...v,
    parentContractId: v.kind === "ANNEX" ? v.parentContractId : null,
    partnerVendorId: v.collectionRoute === "PARTNER" ? v.partnerVendorId : null,
  }));
export type ContractInput = z.infer<typeof contractSchema>;

export const invoiceSchema = z
  .object({
    contractId: requiredId("hợp đồng"),
    invoiceNo: text(60, "Số hóa đơn"),
    issueDate: optionalDay("Ngày xuất"),
    dueDate: optionalDay("Hạn thanh toán"),
    amountExVat: money("Tiền trước VAT"),
    /** Bỏ trống → lấy VAT% của hợp đồng. */
    vatRate: vatRate.nullish().transform((v) => (v === undefined ? null : v)),
    docUrl,
    note: text(4000, "Ghi chú"),
    /** OGS-182: không gửi (lời gọi cũ) → Doanh thu. */
    revenueType: oneOf(REVENUE_TYPES, "Loại doanh thu").default(DEFAULT_REVENUE_TYPE),
  })
  .superRefine((v, ctx) => {
    if (v.issueDate && v.dueDate && v.dueDate < v.issueDate) ctx.addIssue({ code: "custom", message: FIN_MSG.dueBeforeIssue, path: ["dueDate"] });
  });
export type InvoiceInput = z.infer<typeof invoiceSchema>;

export const legSchema = z
  .object({
    route: oneOf(LEG_ROUTES, "Chặng"),
    amount: money("Số tiền"),
    date: requiredDay("Ngày"),
    bankTransactionId: optionalId,
    docUrl,
    note: text(2000, "Ghi chú"),
  })
  .superRefine((v, ctx) => {
    if (v.bankTransactionId && !legReachesOgs(v.route)) ctx.addIssue({ code: "custom", message: FIN_MSG.bankNotForLeg, path: ["bankTransactionId"] });
  });
export type LegInput = z.infer<typeof legSchema>;

export const expenseSchema = z.object({
  date: requiredDay("Ngày chi"),
  vendorId: optionalId,
  costCenterId: requiredId("Cost Center"),
  contractId: optionalId,
  description: text(2000, "Nội dung").transform((v) => v ?? ""),
  amountExVat: money("Tiền trước VAT"),
  vatRate,
  bankTransactionId: optionalId,
  docUrl,
  /** OGS-202: Hạn thanh toán — không bắt buộc (không gửi / trống → null). */
  dueDate: optionalDay("Hạn thanh toán"),
});
export type ExpenseInput = z.infer<typeof expenseSchema>;

export const bankSchema = z.object({
  date: requiredDay("Ngày giao dịch"),
  direction: oneOf(BANK_DIRECTIONS, "Chiều"),
  amount: money("Số tiền"),
  account: text(120, "Tài khoản"),
  counterparty: text(200, "Đối tác giao dịch"),
  content: text(2000, "Nội dung"),
  reference: text(120, "Mã tham chiếu"),
});
export type BankInput = z.infer<typeof bankSchema>;

export const idSchema = z.string().regex(ID_RE, "Mã không hợp lệ");

/** Parse input của action Finance → lỗi thành câu tiếng Việt (ActionError). */
export function parseFinanceInput<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new ActionError(issue?.message && !/^(Invalid|Expected)/.test(issue.message) ? issue.message : "Dữ liệu không hợp lệ");
  }
  return result.data;
}

/** Date UTC-midnight → "YYYY-MM-DD" (null giữ null). */
export function ymd(date: Date | null | undefined): string | null {
  return date ? date.toISOString().slice(0, 10) : null;
}
