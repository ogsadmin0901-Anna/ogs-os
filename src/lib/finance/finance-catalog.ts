// Danh mục Finance (OGS-69 FIN-01) — hằng trong code, không có màn sửa (danh mục do CEO duyệt; sửa trên giao diện = US sau).
// Cột DB lưu ĐÚNG chữ hiển thị (status / billingFrequency / revenueRecognition) để đối soát với Sheet; đổi chữ ở đây thì dữ liệu
// cũ phải đổi theo. THUẦN — dùng chung server + client.
//
// Spec 05.x chưa dán chữ danh mục: PO chỉ chốt "Đang review HD" (Contract Status mặc định) và "Chưa nhập" (Billing Frequency mặc
// định) — các giá trị còn lại tạm dựng, OGS đối soát sau.

/** Contract Status — 8 giá trị, chọn tay (không có máy trạng thái tự chuyển). */
export const CONTRACT_STATUSES = [
  "Đang review HD",
  "Chờ ký",
  "Đã ký",
  "Đang thực hiện",
  "Tạm dừng",
  "Hoàn thành",
  "Đã thanh lý",
  "Hủy",
] as const;
export type ContractStatus = (typeof CONTRACT_STATUSES)[number];
export const DEFAULT_CONTRACT_STATUS: ContractStatus = "Đang review HD";

/**
 * Mã dịch của các giá trị danh mục tiếng Việt (OGS-73): DB vẫn lưu đúng chữ tiếng Việt; giao diện EN đổi chữ qua
 * messages common.finContractStatus / finBillingFrequency / finRevenueRecognition theo mã này. Giá trị lạ → hiện nguyên chữ.
 */
export const CONTRACT_STATUS_CODE: Record<ContractStatus, string> = {
  "Đang review HD": "REVIEW",
  "Chờ ký": "AWAITING_SIGNATURE",
  "Đã ký": "SIGNED",
  "Đang thực hiện": "IN_PROGRESS",
  "Tạm dừng": "PAUSED",
  "Hoàn thành": "COMPLETED",
  "Đã thanh lý": "LIQUIDATED",
  "Hủy": "CANCELLED",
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
 * Loại doanh thu của hóa đơn (OGS-182, cột fin_invoice.revenue_type — enum FinRevenueType). Chỉ "Doanh thu" được cộng vào Doanh thu
 * ghi nhận: báo cáo DT/CP/LN (pnl-model.ts actualsOf) và KPI doanh thu của Tổng quan CEO (goal-business-model.ts sumRevenue).
 * Đặt cọc và tiền thu hộ (TK 3388) không phải doanh thu. Chữ hiển thị: messages common.finRevenueType.
 */
export const REVENUE_TYPES = ["REVENUE", "DEPOSIT", "COLLECTION_3388"] as const;
export type RevenueType = (typeof REVENUE_TYPES)[number];
export const DEFAULT_REVENUE_TYPE: RevenueType = "REVENUE";
export const REVENUE_TYPE_LABEL: Record<RevenueType, string> = {
  REVENUE: "Doanh thu",
  DEPOSIT: "Đặt cọc",
  COLLECTION_3388: "Thu hộ (TK 3388)",
};

/** Hóa đơn này có được cộng vào Doanh thu ghi nhận / KPI doanh thu không (chỉ loại "Doanh thu"). */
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

/** Tab của /finance (?tab=). */
export const FINANCE_TABS = [
  { key: "contracts", label: "Hợp đồng" },
  // OGS-177: Phụ lục V6.3 (Khách + Nhãn + Báo giá → CEO duyệt → file hai bên ký → Cấp PRJ).
  { key: "annexes", label: "Phụ lục" },
  { key: "invoices", label: "Hóa đơn" },
  { key: "expenses", label: "Khoản chi" },
  { key: "bank", label: "Giao dịch NH" },
  { key: "vendors", label: "Nhà cung cấp" },
  // OGS-85: báo cáo Kế hoạch vs Thực tế (chữ EN: pnl-i18n.ts tabLabel).
  { key: "pnl", label: "Doanh thu / Chi phí / Lợi nhuận" },
  { key: "locks", label: "Khóa kỳ" },
] as const;
export type FinanceTab = (typeof FINANCE_TABS)[number]["key"];

/** ?tab= lạ / thiếu → Hợp đồng. */
export function parseFinanceTab(value: unknown): FinanceTab {
  return FINANCE_TABS.some((t) => t.key === value) ? (value as FinanceTab) : "contracts";
}

export function isOneOf<T extends string>(list: readonly T[], value: unknown): value is T {
  return typeof value === "string" && (list as readonly string[]).includes(value);
}
