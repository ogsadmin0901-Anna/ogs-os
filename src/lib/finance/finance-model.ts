import { z } from "zod";
import { ActionError } from "@/lib/action-error";
import { parseDateOnly } from "@/lib/date-only";
import {
  BILLING_FREQUENCIES,
  COLLECTION_ROUTES,
  ACCEPTED_CONTRACT_STATUSES,
  CEO_GROUPS,
  CONTRACT_KINDS,
  LEGACY_CONTRACT_STATUSES,
  DEFAULT_REVENUE_TYPE,
  LEG_ROUTES,
  PAYMENT_METHODS,
  PIT_RATES,
  REVENUE_RECOGNITIONS,
  REVENUE_TYPES,
  legReachesOgs,
  type CeoGroup,
  type PaymentMethod,
  type RevenueType,
} from "@/lib/finance/finance-catalog";
import type { PaymentStatus } from "@/lib/finance/finance-formulas";
import type { Sheet05Record, Sheet05Source } from "@/lib/finance/bank-sheet05-model";
import { DOC_TYPES } from "@/lib/finance/bank-sheet06-model";
import { REJECT_REASON_MAX, type ApprovalStatus, type ExpenseStatusCode } from "@/lib/finance/expense-tab-model";
import { isMonthKey, PREPAID_MAX_MONTHS } from "@/lib/finance/prepaid-model";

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
  legacyContractStatus: "Trạng thái HĐ “{status}” đã bỏ khỏi danh sách — chọn trạng thái khác",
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
  matchLegOverGross:
    "Hóa đơn {code}: thêm đợt thu này thì tổng chặng về OGS vượt số tiền gồm VAT — kiểm lại số tiền khớp, hoặc nối chặng thu đã nhập với giao dịch ở trang hóa đơn",
  deleteContract: "Không xóa được: hợp đồng còn hóa đơn, phụ lục hoặc khoản chi gắn vào",
  deleteInvoice: "Không xóa được: hóa đơn còn chặng thu",
  deleteBank: "Không xóa được: giao dịch đã được chặng thu hoặc khoản chi nối tới",
  deleteVendor: "Không xóa được: nhà cung cấp đã có khoản chi hoặc là đối tác của hợp đồng",
  monthInvalid: "Kỳ không hợp lệ",
  // OGS-203 — Nhập Thu / Nhập Chi / Sub-category.
  customerRequired: "Chưa chọn Khách hàng",
  customerNotFound: "Không tìm thấy khách hàng — tải lại trang",
  projectNotFound: "Không tìm thấy dự án",
  contractNotFound: "Không tìm thấy hợp đồng",
  contractProjectMismatch: "Dự án phải trùng dự án của hợp đồng đã chọn",
  paymentMethodRequired: "Chưa chọn Hình thức thu",
  amountRequired: "Chưa nhập tổng tiền hóa đơn",
  categoryRequired: "Chưa chọn Category",
  subCategoryRequired: "Chưa chọn Sub-category",
  categoryNotFound: "Không tìm thấy Category",
  subCategoryNotFound: "Không tìm thấy Sub-category",
  subCategoryMismatch: "Sub-category không thuộc Category đã chọn",
  subCategoryInactive: "Sub-category này đã ngừng dùng — chọn dòng khác",
  subCategoryDuplicate: "Đã có Sub-category này trong Category đã chọn",
  // OGS-338 — Nhóm CEO của Sub-category.
  ceoGroupPayrollOnly: "Chỉ Sub-category thuộc Category Payroll mới gán được Nhóm CEO",
  alreadyLocked: "Kỳ này đã chốt",
  notLocked: "Kỳ này đang mở",
  // OGS-406 — xin / duyệt mở lại kỳ đã khóa (D3 = B).
  reopenReasonRequired: "Nhập lý do xin mở lại kỳ",
  reopenPending: "Kỳ này đang có yêu cầu mở lại chờ CEO duyệt — không gửi thêm được",
  reopenNotFound: "Không tìm thấy yêu cầu mở kỳ",
  reopenProcessed: "Yêu cầu mở kỳ này đã được xử lý — không đổi được nữa",
  reopenSelfApprove: "Người xin mở kỳ không tự duyệt được",
  reopenApproveForbidden: "Chỉ CEO được duyệt hoặc từ chối yêu cầu mở kỳ",
  reopenRejectNoteRequired: "Nhập lý do từ chối",
  reopenNoteTooLong: "Ghi chú duyệt tối đa 1000 ký tự",
  // OGS-250 — Giao dịch ngân hàng (sheet 05) + Đối soát (sheet 06).
  bankHasMatches: "Giao dịch đang có dòng đối soát, xóa dòng khớp trước",
  docHasMatches: "Chứng từ đang có dòng đối soát, xóa dòng khớp trước",
  bankCodeTaken: "Bank_Txn_ID này đã có — nhập mã khác",
  bankInOutBoth: "Một giao dịch chỉ có Money In hoặc Money Out",
  matchAmountPositive: "Amount matched phải lớn hơn 0",
  matchDocNotFound: "Không tìm thấy chứng từ {code} — Doc Type INV / EXP phải là hóa đơn / khoản chi có thật",
  matchBankNotFound: "Không tìm thấy giao dịch ngân hàng",
  matchLegacyLocked: "Dòng đi theo chặng thu (đợt thu) hoặc chuyển từ liên kết cũ chỉ sửa được Ghi chú — đổi số tiền / chứng từ ở chặng thu hoặc khoản chi",
  // OGS-403 — duyệt khoản chi, đợt chi, budget theo Cost Center.
  expenseApproveForbidden: "Chỉ CEO được duyệt hoặc từ chối khoản chi",
  expenseNotPending: "Khoản chi không ở trạng thái Chờ duyệt",
  expenseNotRejected: "Chỉ gửi lại được khoản chi bị từ chối",
  expenseRejectReasonRequired: "Từ chối phải nhập lý do",
  expenseNotApproved: "Khoản chi chưa được duyệt — chưa thêm đợt chi hay khớp ngân hàng được",
  expenseOverOutstanding: "Vượt số còn phải trả",
  expenseBelowPaid: "Tổng phải trả không được nhỏ hơn số đã thanh toán",
  expenseHasPayments: "Khoản chi đã có đợt chi — xoá đợt chi trước",
  paymentAmountPositive: "Số tiền đợt chi phải lớn hơn 0",
  paymentNotFound: "Không tìm thấy đợt chi",
  paymentBankUsed: "Giao dịch ngân hàng này đã gắn cho một đợt chi khác",
  /** OGS-432 (G1): 1 BNK trả được nhiều khoản chi, tổng các đợt chi ≤ số tiền giao dịch + 1 ₫. */
  paymentBankOverAmount: "Tổng các đợt chi gắn giao dịch ngân hàng này vượt số tiền của giao dịch",
  paymentBankMatchedOld: "Giao dịch ngân hàng này đã có dòng khớp với khoản chi ở Đối soát — xoá dòng khớp cũ trước khi thêm đợt chi",
  paymentDeleteNotApproved: "Khoản chi chưa được duyệt — chưa xoá được đợt chi",
  sheetRowError: "Dòng khớp {code}: {message}",
  bankHasPayments: "Giao dịch đang gắn đợt chi — xoá đợt chi trước",
  matchPaymentLocked: "Dòng khớp này đi theo đợt chi — chỉ sửa được Ghi chú, đổi số tiền ở đợt chi của khoản chi",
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
  /** OGS-203: hóa đơn "Không gắn" hợp đồng → null. */
  contractId: string | null;
  contractCode: string | null;
  contractTitle: string | null;
  /** OGS-412: Contract_ID gốc của file Nhập Excel khi OS chưa có hợp đồng đó (hóa đơn chưa gắn hợp đồng); còn lại null. */
  sourceContractCode?: string | null;
  /** OGS-446: Project_ID gốc của file Nhập Excel khi OS chưa có dự án đó (hóa đơn chưa gắn dự án); còn lại null. */
  sourceProjectCode?: string | null;
  /** OGS-203: Khách hàng của hóa đơn (hóa đơn cũ null → bảng hiện khách suy qua hợp đồng nếu có). */
  customerId: string | null;
  customerName: string | null;
  /** OGS-249: Customer_ID (mã khách) + tên khách riêng (cột "Khách hàng (auto)" của sheet 03). */
  customerCode: string | null;
  customerOnlyName: string | null;
  /** Dự án của hóa đơn (hoặc của hợp đồng khi hóa đơn cũ chưa lưu dự án). */
  projectId: string | null;
  projectCode: string | null;
  projectName: string | null;
  /** OGS-402: Nhãn của dự án (cột Client/Brand tab Doanh thu & Hóa đơn V4) — không có thì null / bỏ trống. */
  brandName?: string | null;
  installment: string | null;
  servicePeriod: string | null;
  /** OGS-203: Hình thức thu — null với hóa đơn cũ. */
  paymentMethod: PaymentMethod | null;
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
  /** OGS-249: Revenue Recognition Date "YYYY-MM-DD" — hóa đơn cũ null. */
  revenueRecognitionDate: string | null;
  /** OGS-249: Nguồn dữ liệu ("OS" / "Nhập Excel") — hóa đơn cũ null. */
  dataSource: string | null;
  /** OGS-249: Collected Date — ngày lần thu gần nhất được tính "Đã thu"; chưa thu → null. */
  collectedDate: string | null;
  /** OGS-249: Bank match — mọi lần thu về OGS đã nối giao dịch NH. */
  bankMatched: boolean;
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
  /** Dự án của hợp đồng gắn khoản chi (nếu có). */
  projectCode: string | null;
  description: string;
  amountExVat: number;
  vatRate: number;
  gross: number;
  bankTransactionId: string | null;
  bankCode: string | null;
  docUrl: string | null;
  /** OGS-202: Hạn thanh toán (Payment Due Date) "YYYY-MM-DD" — không bắt buộc. */
  dueDate: string | null;
  /** OGS-203: null = khoản chi cũ "Chưa phân loại". */
  categoryId: string | null;
  categoryName: string | null;
  subCategoryId: string | null;
  subCategoryName: string | null;
  accountCode: string | null;
  /** Sub-category Ghi P&L (khoản chi cũ không có Sub-category → true, tính P&L như trước). */
  inPnl: boolean;
  pitRate: number;
  pitAmount: number;
  // ---- OGS-403 (Tab 4 V4) ----
  vendorCode: string | null;
  costCenterName: string | null;
  /** Tên dự án của hợp đồng gắn khoản chi (cột Project/Cost Center). */
  projectName: string | null;
  approvalStatus: ApprovalStatus;
  approvedByName: string | null;
  /** ISO. */
  approvedAt: string | null;
  rejectReason: string | null;
  createdByName: string | null;
  /** Đã thanh toán = Σ đợt chi chưa xoá. */
  paid: number;
  /** Còn phải trả = Tổng phải trả − Đã thanh toán (không âm). */
  outstanding: number;
  /** Ngày đợt chi gần nhất. */
  lastPaidDate: string | null;
  /** BNK của các đợt chi chưa xoá (cột Bank match). */
  paymentBanks: string[];
  /** Status tự tính (expense-tab-model.ts expenseStatusCode) theo hôm nay giờ VN. */
  status: ExpenseStatusCode;
  // ---- OGS-432 (nhập sheet 04 FO) — khoản chi cũ: trống / false, payable = gross ----
  /** Tổng phải trả = gồm VAT − thuế TNCN khấu trừ + phí ngoại tệ (expense-tab-model.ts expensePayableOf). Còn phải trả / Status theo số này. */
  payable: number;
  pitWithheld: number | null;
  fxFeePct: number | null;
  fxFeeAmount: number | null;
  accountOverride: string | null;
  excludeFromPnl: boolean;
  foApprovalStatus: string | null;
  dataSource: string | null;
  /** OGS-439: "Tên file hóa đơn" (chữ gốc "Link hóa đơn" của sheet 04 khi không phải link) — chỉ hiện ở chi tiết, không vào Xuất Excel. */
  invoiceFileName?: string | null;
  /** OGS-448: phân bổ chi phí trả trước — Số tháng phân bổ + Phân bổ từ tháng ("YYYY-MM"); trống = không phân bổ. */
  prepaidMonths?: number | null;
  prepaidStartMonth?: string | null;
}

/** OGS-250: 1 giao dịch NH = dữ liệu lưu (Sheet05Source) + 25 cột sheet 05 đã tính (bank-sheet05-model.ts). */
export interface BankRow extends Sheet05Source {
  sheet: Sheet05Record;
  /** Tổng tiền các chặng thu đã nối (cột OS "Đã nối chặng thu" — cuối bảng, chờ Anna chốt). */
  legAmount: number;
  /** Số chặng thu + khoản chi + dòng khớp đang nối. */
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
  /** LOCK | UNLOCK (cũ) | REQUEST | APPROVE | REJECT (OGS-406). */
  action: string;
  reason: string | null;
  /** OGS-406: số mục checklist còn tồn lúc khóa (dòng LOCK); null = dòng khác / dòng cũ. */
  openItems: number | null;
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

/** OGS-203: Sub-category của form Nhập Chi (lọc theo Category, hiện kèm Account_Code). */
export interface SubCategoryOption extends Option {
  categoryId: string;
  accountCode: string;
  inPnl: boolean;
  active: boolean;
}

export interface FinanceOptions {
  /** OGS-203: Khách hàng của form Nhập Thu. */
  customers: Option[];
  /** OGS-203: 4 Category chi cố định + Sub-category (gồm dòng ngừng dùng — form chỉ cho chọn dòng đang dùng). */
  categories: Option[];
  subCategories: SubCategoryOption[];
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
    // OGS-240: nhận cả chữ cũ ("Tạm dừng") để HĐ cũ sửa trường khác vẫn lưu được; chọn MỚI chữ cũ bị chặn ở legacyStatusProblem.
    status: oneOf(ACCEPTED_CONTRACT_STATUSES, "Contract Status"),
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

/**
 * OGS-240: Status HĐ cũ đã bỏ khỏi danh sách chọn ("Tạm dừng") chỉ được GIỮ NGUYÊN trên HĐ đang có chữ đó — tạo mới hay đổi sang chữ cũ
 * → câu lỗi. `oldStatus` null = tạo mới.
 */
export function legacyStatusProblem(oldStatus: string | null, nextStatus: string): string | null {
  if (!(LEGACY_CONTRACT_STATUSES as readonly string[]).includes(nextStatus) || nextStatus === oldStatus) return null;
  return FIN_MSG.legacyContractStatus.replace("{status}", nextStatus);
}

/** OGS-203: mã chống bấm Lưu 2 lần do trình duyệt sinh (UUID) — gửi lại cùng mã → máy chủ trả bản ghi đã tạo. */
const clientRequestId = z
  .string()
  .nullish()
  .transform((v) => (v ? v : null))
  .refine((v) => v === null || /^[A-Za-z0-9_-]{8,64}$/.test(v), "Mã không hợp lệ");

export const invoiceSchema = z
  .object({
    /** OGS-203: Khách hàng — bắt buộc khi tạo (action kiểm: FIN_MSG.customerRequired); hóa đơn cũ sửa lại được khi còn trống. */
    customerId: optionalId,
    /** OGS-203: Dự án, hợp đồng — "Không gắn" = trống. */
    projectId: optionalId,
    contractId: optionalId,
    installment: text(60, "Đợt"),
    servicePeriod: text(120, "Kỳ dịch vụ"),
    invoiceNo: text(60, "Số hóa đơn"),
    issueDate: optionalDay("Ngày xuất"),
    dueDate: optionalDay("Hạn thanh toán"),
    /** Tiền trước VAT (lời gọi cũ). Có amountGross thì máy chủ tính lại từ amountGross. */
    amountExVat: money("Tiền trước VAT").nullish().transform((v) => v ?? null),
    /** OGS-203: Invoice Total (gồm VAT) — form Nhập Thu gửi ô này. */
    amountGross: money("Tổng tiền hóa đơn").nullish().transform((v) => v ?? null),
    /** Bỏ trống → lấy VAT% của hợp đồng (không gắn hợp đồng → VAT mặc định). */
    vatRate: vatRate.nullish().transform((v) => (v === undefined ? null : v)),
    docUrl,
    note: text(4000, "Ghi chú"),
    /** OGS-182: không gửi (lời gọi cũ) → Dịch vụ. */
    revenueType: oneOf(REVENUE_TYPES, "Loại doanh thu").default(DEFAULT_REVENUE_TYPE),
    /** OGS-203: Hình thức thu — bắt buộc khi tạo (action kiểm), hóa đơn cũ để trống được. */
    paymentMethod: optionalOneOf(PAYMENT_METHODS, "Hình thức thu"),
    clientRequestId,
  })
  .superRefine((v, ctx) => {
    if (v.issueDate && v.dueDate && v.dueDate < v.issueDate) ctx.addIssue({ code: "custom", message: FIN_MSG.dueBeforeIssue, path: ["dueDate"] });
    if (v.amountExVat === null && v.amountGross === null) ctx.addIssue({ code: "custom", message: FIN_MSG.amountRequired, path: ["amountGross"] });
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
  /** OGS-203: Category / Sub-category — bắt buộc khi tạo (action kiểm); khoản chi cũ ("Chưa phân loại") sửa được khi còn trống. */
  categoryId: optionalId,
  subCategoryId: optionalId,
  /** OGS-203: PIT % — 0 hoặc 10, không gửi → 0. Tiền PIT máy chủ tự tính (pitAmountOf). */
  pitRate: z
    .number({ error: "PIT% không hợp lệ" })
    .refine((v) => (PIT_RATES as readonly number[]).includes(v), "PIT% không hợp lệ")
    .default(0),
  /**
   * OGS-448: phân bổ chi phí trả trước — «Số tháng phân bổ» (trống / 0 = không phân bổ) + «Phân bổ từ tháng» "YYYY-MM" (trống = tháng của
   * Ngày chi). Không gửi cả 2 ô (API / bản cũ) → giữ nguyên lịch đang có. Máy chủ chuẩn hoá bằng prepaid-model.ts normalizePrepaid.
   */
  prepaidMonths: z
    .number({ error: "Số tháng phân bổ phải là số" })
    .int("Số tháng phân bổ phải là số nguyên")
    .min(0, "Số tháng phân bổ không được âm")
    .max(PREPAID_MAX_MONTHS, `Số tháng phân bổ tối đa ${PREPAID_MAX_MONTHS}`)
    .nullish(),
  prepaidStartMonth: z
    .string({ error: "Tháng bắt đầu phân bổ không hợp lệ" })
    .trim()
    .refine((v) => v === "" || isMonthKey(v), "Tháng bắt đầu phân bổ không hợp lệ")
    .nullish(),
  clientRequestId,
});
export type ExpenseInput = z.infer<typeof expenseSchema>;

/** OGS-203: popup "+ Thêm mới" Sub-category của form Nhập Chi. */
export const subCategorySchema = z.object({
  categoryId: requiredId("Category"),
  name: requiredText(120, "Tên Sub-category"),
  accountCode: requiredText(20, "Account_Code").refine((v) => /^[0-9A-Za-z.]{1,20}$/.test(v), "Account_Code chỉ gồm chữ số / chữ cái"),
  /** "Ghi P&L" — mặc định Có. */
  inPnl: z.boolean().default(true),
});
export type SubCategoryInput = z.infer<typeof subCategorySchema>;

/** OGS-338: đổi "Nhóm CEO" của 1 Sub-category — null = Không. */
export const subCategoryCeoGroupSchema = z.strictObject({
  id: requiredId("Sub-category"),
  ceoGroup: z.enum(CEO_GROUPS).nullable(),
});

/** Dòng màn Expense → Sub-category (OGS-338). */
export interface SubCategoryRow {
  id: string;
  categoryId: string;
  categoryName: string;
  name: string;
  accountCode: string;
  inPnl: boolean;
  active: boolean;
  ceoGroup: CeoGroup | null;
  /** Gán được Nhóm CEO (Category Payroll). */
  payroll: boolean;
  expenseCount: number;
}

/** Tiền VND tuỳ chọn ≥ 0 (null = trống). */
const optionalMoney = (label: string) => money(label).nullish().transform((v) => (v === undefined ? null : v));
/** Số dư (có thể âm), tuỳ chọn. */
const optionalSignedMoney = (label: string) =>
  z
    .number({ error: `${label} phải là số` })
    .int(`${label} phải là số nguyên (đồng)`)
    .min(-MAX_MONEY, `${label} quá lớn`)
    .max(MAX_MONEY, `${label} quá lớn`)
    .nullish()
    .transform((v) => (v === undefined ? null : v));

/**
 * OGS-250: form Thêm / Sửa giao dịch NH = các cột nhập của sheet 05 (A, C–N, Phân loại dòng tiền, Review flag, Ghi chú). Tên trường báo lỗi
 * theo tên cột sheet. Bank_Txn_ID trống: tạo → tự cấp mã, sửa → giữ mã cũ.
 */
export const bankSchema = z
  .object({
    code: text(20, "Bank_Txn_ID"),
    date: requiredDay("Transaction Date"),
    txnTime: text(20, "Thời gian lệnh"),
    reference: text(120, "Reference Number"),
    counterBank: text(200, "Ngân hàng đối ứng"),
    counterAccount: text(60, "TK đối ứng"),
    counterparty: text(200, "Tên đối ứng"),
    content: text(2000, "Description"),
    moneyIn: money("Money In"),
    moneyOut: money("Money Out"),
    fee: optionalMoney("Phí"),
    feeVat: optionalMoney("VAT phí"),
    statementBalance: optionalSignedMoney("Running Balance (sao kê)"),
    cashflowCategory: text(120, "Phân loại dòng tiền"),
    reviewFlag: text(120, "Review flag"),
    note: text(4000, "Ghi chú"),
  })
  .superRefine((v, ctx) => {
    if (v.moneyIn > 0 && v.moneyOut > 0) ctx.addIssue({ code: "custom", message: FIN_MSG.bankInOutBoth, path: ["moneyOut"] });
  });
export type BankInput = z.infer<typeof bankSchema>;

/** OGS-250: thêm / sửa 1 dòng khớp (bảng A sheet 06). Doc_ID của INV / EXP = mã hóa đơn / khoản chi (máy chủ tra lại). */
export const bankMatchSchema = z.object({
  bankTransactionId: requiredId("Bank_Txn_ID"),
  docType: oneOf(DOC_TYPES, "Doc Type"),
  docCode: requiredText(60, "Doc_ID"),
  amount: z
    .number({ error: "Amount matched phải là số" })
    .int("Amount matched phải là số nguyên (đồng)")
    .max(MAX_MONEY, "Amount matched quá lớn")
    .refine((v) => v > 0, FIN_MSG.matchAmountPositive),
  note: text(4000, "Ghi chú"),
});
export type BankMatchInput = z.infer<typeof bankMatchSchema>;

// ---------- OGS-403: đợt chi, duyệt, budget ----------

/** Thêm 1 đợt chi (drawer khoản chi). BNK tùy chọn (chiều Ra, chưa gắn đợt chi khác — máy chủ kiểm). */
export const expensePaymentSchema = z.strictObject({
  expenseId: requiredId("Khoản chi"),
  amount: z
    .number({ error: "Số tiền đợt chi phải là số" })
    .int("Số tiền đợt chi phải là số nguyên (đồng)")
    .max(MAX_MONEY, "Số tiền đợt chi quá lớn")
    .refine((v) => v > 0, FIN_MSG.paymentAmountPositive),
  paidDate: requiredDay("Ngày chi"),
  note: text(1000, "Ghi chú"),
  bankTransactionId: optionalId,
});
export type ExpensePaymentInput = z.infer<typeof expensePaymentSchema>;

/** CEO từ chối: bắt buộc lý do. */
export const expenseRejectSchema = z.strictObject({
  expenseId: requiredId("Khoản chi"),
  reason: z
    .string({ error: FIN_MSG.expenseRejectReasonRequired })
    .transform((v) => v.trim())
    .refine((v) => v.length > 0, FIN_MSG.expenseRejectReasonRequired)
    .refine((v) => v.length <= REJECT_REASON_MAX, "Lý do quá dài"),
});

/** Nhập budget: Cost Center + kỳ tháng + số tiền ≥ 0 (nhập lại cùng Cost Center + kỳ = cập nhật). */
export const costCenterBudgetSchema = z.strictObject({
  costCenterId: requiredId("Cost Center"),
  period: z.string().regex(/^(20\d{2}|2100)-(0[1-9]|1[0-2])$/, FIN_MSG.monthInvalid),
  amount: money("Budget"),
  note: text(1000, "Ghi chú"),
});
export type CostCenterBudgetInput = z.infer<typeof costCenterBudgetSchema>;

/** OGS-250: 4 số "(sao kê)" của 1 tháng (bảng B sheet 06). Trống = chưa nhập. */
export const bankMonthSchema = z.object({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Kỳ không hợp lệ"),
  opening: optionalSignedMoney("Opening (sao kê)"),
  totalCredit: optionalMoney("Tổng ghi có (sao kê)"),
  totalDebit: optionalMoney("Tổng ghi nợ (sao kê, chưa gồm phí)"),
  closing: optionalSignedMoney("Closing (sao kê)"),
});
export type BankMonthInput = z.infer<typeof bankMonthSchema>;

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
