// Danh mục Finance (OGS-69 FIN-01) — hằng trong code, không có màn sửa (danh mục do CEO duyệt; sửa trên giao diện = US sau).
// Cột DB lưu ĐÚNG chữ hiển thị (status / billingFrequency / revenueRecognition) để đối soát với Sheet; đổi chữ ở đây thì dữ liệu
// cũ phải đổi theo. THUẦN — dùng chung server + client.
//
// Spec 05.x chưa dán chữ danh mục: PO chỉ chốt "Đang review HD" (Contract Status mặc định) và "Chưa nhập" (Billing Frequency mặc
// định) — các giá trị còn lại tạm dựng, OGS đối soát sau.

/**
 * Contract Status — 8 giá trị chọn được, ĐÚNG thứ tự Mockup V6.3 (OGS-240), chọn tay (không có máy trạng thái tự chuyển).
 * DB giữ chữ cũ, chỉ đổi chữ hiển thị (messages common.finContractStatus): "Đang review HD" → Đang review HĐ, "Chờ ký" → Đang ký HĐ,
 * "Đã ký" → Đã ký HĐ, "Đã thanh lý" → Đã nghiệm thu & thanh lý HĐ, "Hủy" → Hủy HĐ. "Đang nghiệm thu" mới, lưu đúng chữ này.
 */
export const CONTRACT_STATUSES = [
  "Đang review HD",
  "Chờ ký",
  "Đã ký",
  "Đang thực hiện",
  "Đang nghiệm thu",
  "Hoàn thành",
  "Đã thanh lý",
  "Hủy",
] as const;
export type ContractStatus = (typeof CONTRACT_STATUSES)[number];
export const DEFAULT_CONTRACT_STATUS: ContractStatus = "Đang review HD";

/**
 * Trạng thái cũ đã bỏ khỏi danh sách chọn (OGS-240: "Tạm dừng" — Mockup V6.3 không có). Anna chốt quy đổi Tạm dừng → Hủy bằng SQL chạy tay
 * (prisma/sql/manual/2026-12-24-ogs240-tam-dung-sang-huy.sql, chạy sau khi Anna duyệt). Trước khi chạy / sau khi quay lui, dữ liệu cũ vẫn
 * hiện đúng tên, vẫn lưu lại được khi sửa trường khác, và người sửa tay sang trạng thái mới được.
 */
export const LEGACY_CONTRACT_STATUSES = ["Tạm dừng"] as const;
export type LegacyContractStatus = (typeof LEGACY_CONTRACT_STATUSES)[number];
/** Mọi chữ Status HĐ hợp lệ trong DB (8 chọn được + chữ cũ). */
export type AnyContractStatus = ContractStatus | LegacyContractStatus;
export const ACCEPTED_CONTRACT_STATUSES: readonly AnyContractStatus[] = [...CONTRACT_STATUSES, ...LEGACY_CONTRACT_STATUSES];

/** Lựa chọn của ô Status HĐ: 8 mục; giá trị đang lưu là chữ cũ ("Tạm dừng") thì thêm cuối để ô không bị trống. */
export function contractStatusChoices(current: string | null | undefined): string[] {
  const base: string[] = [...CONTRACT_STATUSES];
  return current && !base.includes(current) && (LEGACY_CONTRACT_STATUSES as readonly string[]).includes(current) ? [...base, current] : base;
}

/**
 * Mã dịch của các giá trị danh mục tiếng Việt (OGS-73): DB vẫn lưu đúng chữ tiếng Việt; giao diện đổi chữ qua
 * messages common.finContractStatus / finBillingFrequency / finRevenueRecognition theo mã này. Giá trị lạ → hiện nguyên chữ.
 */
export const CONTRACT_STATUS_CODE: Record<AnyContractStatus, string> = {
  "Đang review HD": "REVIEW",
  "Chờ ký": "AWAITING_SIGNATURE",
  "Đã ký": "SIGNED",
  "Đang thực hiện": "IN_PROGRESS",
  "Đang nghiệm thu": "ACCEPTING",
  "Hoàn thành": "COMPLETED",
  "Đã thanh lý": "LIQUIDATED",
  "Hủy": "CANCELLED",
  "Tạm dừng": "PAUSED",
};

/** Loại HĐ — 2 giá trị. */
export const CONTRACT_KINDS = ["CONTRACT", "ANNEX"] as const;
export type ContractKind = (typeof CONTRACT_KINDS)[number];
export const CONTRACT_KIND_LABEL: Record<ContractKind, string> = { CONTRACT: "Hợp đồng", ANNEX: "Phụ lục" };

/** Billing Frequency — 5 giá trị. */
export const BILLING_FREQUENCIES = ["Chưa nhập", "Một lần", "Hàng tháng", "Hàng quý", "Theo mốc"] as const;
export type BillingFrequency = (typeof BILLING_FREQUENCIES)[number];
export const DEFAULT_BILLING_FREQUENCY: BillingFrequency = "Chưa nhập";

/** Revenue Recognition — 3 giá trị (không bắt buộc). */
export const REVENUE_RECOGNITIONS = ["Một lần", "Theo tháng", "Theo mốc nghiệm thu"] as const;
export type RevenueRecognition = (typeof REVENUE_RECOGNITIONS)[number];

export const BILLING_FREQUENCY_CODE: Record<BillingFrequency, string> = {
  "Chưa nhập": "NOT_SET",
  "Một lần": "ONCE",
  "Hàng tháng": "MONTHLY",
  "Hàng quý": "QUARTERLY",
  "Theo mốc": "MILESTONE",
};

export const REVENUE_RECOGNITION_CODE: Record<RevenueRecognition, string> = {
  "Một lần": "ONCE",
  "Theo tháng": "MONTHLY",
  "Theo mốc nghiệm thu": "ACCEPTANCE_MILESTONE",
};

/** Đường thu tiền của hợp đồng. */
export const COLLECTION_ROUTES = ["DIRECT", "PARTNER"] as const;
export type CollectionRoute = (typeof COLLECTION_ROUTES)[number];
export const COLLECTION_ROUTE_LABEL: Record<CollectionRoute, string> = { DIRECT: "Trực tiếp", PARTNER: "Qua đối tác" };

/** Chặng thu của hóa đơn (FIN-02). */
export const LEG_ROUTES = ["CLIENT_OGS", "CLIENT_PARTNER", "PARTNER_OGS"] as const;
export type LegRoute = (typeof LEG_ROUTES)[number];
export const LEG_ROUTE_LABEL: Record<LegRoute, string> = {
  CLIENT_OGS: "Client → OGS",
  CLIENT_PARTNER: "Client → Đối tác",
  PARTNER_OGS: "Đối tác → OGS",
};
/** Chặng có đích là OGS — chỉ chặng này được nối BNK và được tính "Đã về OGS". */
export function legReachesOgs(route: string): boolean {
  return route === "CLIENT_OGS" || route === "PARTNER_OGS";
}

/**
 * Loại doanh thu của hóa đơn (OGS-182, cột fin_invoice.revenue_type — enum FinRevenueType). Chỉ "Dịch vụ" (REVENUE) được cộng vào Doanh thu
 * ghi nhận: báo cáo DT/CP/LN (pnl-model.ts actualsOf) và KPI doanh thu của Tổng quan CEO (goal-business-model.ts sumRevenue).
 * Đặt cọc và tiền thu hộ (TK 3388) không phải doanh thu. OGS-203: 5 loại theo file FO — REVENUE đổi nhãn "Doanh thu" → "Dịch vụ" (giữ giá
 * trị, nên thẻ Doanh thu ghi nhận không đổi số); thêm Thu nhập tài chính, Thu nhập khác — CHƯA cộng vào Doanh thu ghi nhận (spec mục 12;
 * muốn gộp thì chỉ sửa countsAsRevenue). Thứ tự = thứ tự trong form. Chữ hiển thị: messages common.finRevenueType.
 */
export const REVENUE_TYPES = ["REVENUE", "FINANCIAL_INCOME", "OTHER_INCOME", "DEPOSIT", "COLLECTION_3388"] as const;
export type RevenueType = (typeof REVENUE_TYPES)[number];
export const DEFAULT_REVENUE_TYPE: RevenueType = "REVENUE";
export const REVENUE_TYPE_LABEL: Record<RevenueType, string> = {
  REVENUE: "Dịch vụ",
  FINANCIAL_INCOME: "Thu nhập tài chính",
  OTHER_INCOME: "Thu nhập khác",
  DEPOSIT: "Đặt cọc",
  COLLECTION_3388: "Thu hộ (TK 3388)",
};

/**
 * Hình thức thu của hóa đơn (OGS-203, cột fin_invoice.payment_method — enum FinPaymentMethod). Bắt buộc với hóa đơn mới; hóa đơn cũ NULL
 * (không tự điền). Chữ hiển thị: messages common.finPaymentMethod.
 */
export const PAYMENT_METHODS = ["TRANSFER", "OFFSET", "ACCEPTANCE_DEDUCTION", "DEPOSIT"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

/** PIT % của khoản chi (OGS-203): chỉ 0 hoặc 10, mặc định 0. */
export const PIT_RATES = [0, 10] as const;
export type PitRate = (typeof PIT_RATES)[number];

/** Tiền PIT = tiền trước VAT × PIT% / 100, làm tròn đồng (OGS-203 — chỉ để báo cáo, không đổi số tiền phải trả). */
export function pitAmountOf(amountExVat: number, pitRate: number): number {
  return Math.round((amountExVat * pitRate) / 100);
}

/**
 * 4 Category chi cố định theo file FO (OGS-203) — id trùng dữ liệu nạp ở prisma/sql/2026-12-23-ogs203-fin-expense-categories.sql.
 * Account_Code "Ghi P&L = No" (in_pnl = false): 334, 3383, 3335, 3331, 242.
 */
export const EXPENSE_CATEGORY_IDS = ["fincat_cogs", "fincat_ga", "fincat_payroll", "fincat_sales"] as const;
export const NON_PNL_ACCOUNT_CODES = ["334", "3383", "3335", "3331", "242"] as const;
/** Category Payroll (lương, bảo hiểm…). */
export const PAYROLL_CATEGORY_ID = "fincat_payroll";

/**
 * OGS-446: tài khoản tiền gửi / đầu tư (1281 — tiền gửi có kỳ hạn, vd "Chứng chỉ tiền gửi"): tiền ra ngân hàng nhưng KHÔNG phải chi phí →
 * không vào P&L, không vào Thực chi của Ngân sách Cost Center. Tab Ngân hàng giữ nguyên. Sub-category "Tiền gửi / Đầu tư" (G&A, TK 1281,
 * Ghi P&L = Không) thêm bởi prisma/sql/2027-01-02-ogs446-pnl-khop-fo.sql.
 */
export const INVESTMENT_ACCOUNT_CODE = "1281";
export const INVESTMENT_SUB_CATEGORY_ID = "finsub_ga_10";
export const INVESTMENT_SUB_CATEGORY_NAME = "Tiền gửi / Đầu tư";

/**
 * OGS-338: "Nhóm CEO" của Sub-category chi (cột fin_expense_sub_category.ceo_group) — SALARY (Lương) | INSURANCE (Bảo hiểm) | null (Không).
 * Chỉ gán được cho Sub-category thuộc Category Payroll. Khối D (P&L Summary) của tab Mục tiêu kinh doanh /ceo đọc Actual Lương / Bảo hiểm
 * theo nhóm này. Chữ hiển thị: messages components.finance.subCategories.group.<giá trị>.
 */
export const CEO_GROUPS = ["SALARY", "INSURANCE"] as const;
export type CeoGroup = (typeof CEO_GROUPS)[number];

/** Giá trị DB → nhóm CEO; lạ / trống → null. */
export const ceoGroupOf = (v: unknown): CeoGroup | null => ((CEO_GROUPS as readonly unknown[]).includes(v) ? (v as CeoGroup) : null);

/**
 * Nhóm CEO đã có nguồn số thực tế: chỉ đếm Sub-category Payroll vừa gán nhóm vừa "Ghi P&L = Có". Gán cho Sub-category "Ghi P&L = Không"
 * (334, 3383…) không tính — khoản chi đó bị loại khỏi P&L, nên dòng nhóm ở khối D phải hiện «Chưa có dữ liệu», không phải 0 (OGS-338).
 * Cùng luật với truy vấn nhóm ở radar-server.ts loadPlanActuals.
 */
export function assignedCeoGroups(rows: readonly { ceoGroup: unknown; inPnl: boolean; categoryId?: string | null }[]): CeoGroup[] {
  const set = new Set<CeoGroup>();
  for (const r of rows) {
    const g = ceoGroupOf(r.ceoGroup);
    if (g && r.inPnl && (r.categoryId === undefined || canHaveCeoGroup(r.categoryId))) set.add(g);
  }
  return CEO_GROUPS.filter((g) => set.has(g));
}

/** Sub-category này có được gán Nhóm CEO không (chỉ Category Payroll). */
export const canHaveCeoGroup = (categoryId: string | null | undefined): boolean => categoryId === PAYROLL_CATEGORY_ID;

/** Hóa đơn này có được cộng vào Doanh thu ghi nhận / KPI doanh thu không (chỉ loại "Dịch vụ" — REVENUE). */
export function countsAsRevenue(type: string): boolean {
  return type === "REVENUE";
}

/** Chiều giao dịch ngân hàng. */
export const BANK_DIRECTIONS = ["IN", "OUT"] as const;
export type BankDirection = (typeof BANK_DIRECTIONS)[number];
export const BANK_DIRECTION_LABEL: Record<BankDirection, string> = { IN: "Vào", OUT: "Ra" };

/** 4 Cost Center hệ thống tự tạo (ensureFinanceSeeded). Mặc định của hợp đồng / khoản chi: CC01. */
export const COST_CENTERS = [
  { code: "CC01", name: "Dự án khách hàng" },
  { code: "CC02", name: "Vận hành chung" },
  { code: "CC03", name: "Kinh doanh & Marketing" },
  { code: "CC04", name: "Hành chính & Nhân sự" },
] as const;
export const DEFAULT_COST_CENTER_CODE = "CC01";

/** VAT% mặc định. */
export const DEFAULT_VAT_RATE = 10;

/**
 * 9 tab V6.3 của /finance (OGS-201, màn W09) — ĐÚNG thứ tự này (?tab=) + tab Working File (OGS-302, cuối thanh tab, chỉ CEO / vai gộp). Chữ hiển thị: messages common.financeTab.<key>.
 * Màn cũ (OGS-69 / 85 / 177) nằm thành mục con (?sub=) của tab V6.3: Hợp đồng, Phụ lục trong Revenue & Invoice; Nhà cung cấp trong
 * Expense & Payment; Khóa kỳ trong P&L. Financial Model 2027: "Đang xây dựng". Bank Reconciliation, AR & AP Tracker (OGS-202): chỉ người có
 * quyền riêng finance.recon.view thấy (FINANCE_RECON_TABS).
 */
export const FINANCE_TABS = [
  { key: "dashboard" },
  { key: "tasks" },
  { key: "revenue" },
  { key: "expense" },
  // OGS-404 (FIN Studio V4 Tab 5): "Ngân hàng & Đối soát" = Giao dịch NH + Đối soát gộp 1 tab, 2 sub-tab (?sub=transactions|reconciliation).
  // OGS-449: + sub-tab Tiền gửi & CCTG (?sub=deposits).
  { key: "bank" },
  { key: "arap" },
  { key: "pnl" },
  { key: "model2027" },
  { key: "files" },
] as const;
export type FinanceTab = (typeof FINANCE_TABS)[number]["key"];

/** Tab chỉ hiện "Đang xây dựng". */
export const FINANCE_PLACEHOLDER_TABS: readonly FinanceTab[] = ["model2027"];

/**
 * OGS-250 (Anna chốt 24/12 17:59): tab ẩn khỏi thanh tab — chỉ gỡ khỏi giao diện, giữ code + dữ liệu (OGS-223 / TASK-0264 HOLD).
 * Mở thẳng ?tab=model2027 vẫn ra "Đang xây dựng".
 */
export const FINANCE_HIDDEN_TABS: readonly FinanceTab[] = ["model2027"];

/**
 * OGS-401: neo của 2 phần AR / AP ở tab Công nợ (nút "Xem AR" / "Xem AP" của Tổng quan → /finance?tab=arap#fin-ar). OGS-405: AR / AP là 2
 * sub-tab (?sub=ar|ap) — nút của Tổng quan mở đúng sub-tab, neo giữ cho link cũ.
 */
export const ARAP_ANCHOR = { ar: "fin-ar", ap: "fin-ap" } as const;

/** OGS-202: tab cần quyền riêng finance.recon.view — không có quyền thì ẩn tab, mở thẳng / gọi API → 403. */
export const FINANCE_RECON_TABS: readonly FinanceTab[] = ["arap"];

/** OGS-404: sub-tab Đối soát của tab Ngân hàng & Đối soát cần finance.recon.view — thiếu quyền thì ẩn sub-tab, mở thẳng → 403. */
export const FINANCE_RECON_SUBTABS: readonly FinanceSubtab[] = ["reconciliation"];

/** Chỗ đang mở cần quyền finance.recon.view (tab AR & AP hoặc sub-tab Đối soát). */
export function needsReconPermission(loc: FinanceLocation): boolean {
  return FINANCE_RECON_TABS.includes(loc.tab) || (loc.sub !== null && FINANCE_RECON_SUBTABS.includes(loc.sub));
}

/**
 * OGS-302: tab "Working File" (?tab=files) — chỉ CEO và vai gộp Tài chính & Nhân sự (luật src/lib/working-files/working-file-model.ts),
 * KHÔNG theo finance.view: Admin / Kế toán / vai Tài chính riêng vào được /finance nhưng không thấy tab, mở thẳng → 403.
 */
export const FINANCE_WORKING_FILE_TABS: readonly FinanceTab[] = ["files"];

/** Mục con của tab (?sub=), mục đầu = mặc định. Chữ hiển thị: messages common.financeSub.<key>. */
export const FINANCE_SUBTABS = {
  revenue: ["invoices", "contracts", "annexes"],
  // OGS-338: Sub-category (danh mục chi + cột "Nhóm CEO" Lương / Bảo hiểm cho khối P&L của /ceo).
  expense: ["expenses", "vendors", "subcategories"],
  pnl: ["report", "locks"],
  // OGS-404: Giao dịch | Đối soát. OGS-449: + Tiền gửi & CCTG (chỉ cần finance.view).
  bank: ["transactions", "reconciliation", "deposits"],
  // OGS-405: Phải thu (AR) | Phải trả (AP).
  arap: ["ar", "ap"],
} as const satisfies Partial<Record<FinanceTab, readonly string[]>>;
export type FinanceSubtab = (typeof FINANCE_SUBTABS)[keyof typeof FINANCE_SUBTABS][number];

/**
 * Link cũ ?tab=<tab V5> → chỗ mới (tab + mục con). "appendices" / "period-lock" là tên spec gọi; "annexes" / "locks" là key cũ trong
 * code (link sẵn có trong app, vd ?tab=annexes&task=…, ?tab=expenses&edit=…).
 */
export const LEGACY_FINANCE_TABS: Readonly<Record<string, { tab: FinanceTab; sub: FinanceSubtab | null }>> = {
  contracts: { tab: "revenue", sub: "contracts" },
  appendices: { tab: "revenue", sub: "annexes" },
  annexes: { tab: "revenue", sub: "annexes" },
  invoices: { tab: "revenue", sub: "invoices" },
  expenses: { tab: "expense", sub: "expenses" },
  vendors: { tab: "expense", sub: "vendors" },
  "period-lock": { tab: "pnl", sub: "locks" },
  locks: { tab: "pnl", sub: "locks" },
  // OGS-404: tab Đối soát cũ → sub-tab Đối soát của tab Ngân hàng & Đối soát (?tab=bank cũ tự mở sub-tab đầu = Giao dịch).
  reconciliation: { tab: "bank", sub: "reconciliation" },
};

export interface FinanceLocation {
  tab: FinanceTab;
  /** null = tab không có mục con. */
  sub: FinanceSubtab | null;
}

export function subtabsOf(tab: FinanceTab): readonly FinanceSubtab[] {
  return (FINANCE_SUBTABS as Partial<Record<FinanceTab, readonly FinanceSubtab[]>>)[tab] ?? [];
}

/** ?tab= + ?sub= → chỗ mở. Tab V6.3 → mục con hợp lệ hoặc mục đầu; link cũ → chỗ mới; tab lạ / thiếu → Dashboard. */
export function parseFinanceLocation(tab: unknown, sub?: unknown): FinanceLocation {
  if (typeof tab === "string" && Object.prototype.hasOwnProperty.call(LEGACY_FINANCE_TABS, tab)) return { ...LEGACY_FINANCE_TABS[tab] };
  const key = FINANCE_TABS.some((t) => t.key === tab) ? (tab as FinanceTab) : "dashboard";
  const subs = subtabsOf(key);
  if (subs.length === 0) return { tab: key, sub: null };
  return { tab: key, sub: subs.includes(sub as FinanceSubtab) ? (sub as FinanceSubtab) : subs[0] };
}

/** ?tab= lạ / thiếu → Dashboard (link cũ → tab V6.3 chứa màn đó). */
export function parseFinanceTab(value: unknown): FinanceTab {
  return parseFinanceLocation(value).tab;
}

export function isOneOf<T extends string>(list: readonly T[], value: unknown): value is T {
  return typeof value === "string" && (list as readonly string[]).includes(value);
}
