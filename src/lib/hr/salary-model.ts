// Lương nhân viên (OGS-68) — logic THUẦN (test ở salary-model.test.ts). Dùng ở server (salary-server.ts, hr-salary action) và
// client (tab Lương, xuất Excel). Không đọc DB.

/** 4 khoản tiền của 1 dòng lương (VND, số nguyên ≥ 0). Gross = tổng 4 khoản, server tự tính. */
export const SALARY_MONEY_FIELDS = ["baseSalary", "phoneAllowance", "travelAllowance", "mealAllowance"] as const;
export type SalaryMoneyField = (typeof SALARY_MONEY_FIELDS)[number];

export const SALARY_FIELD_LABEL: Record<SalaryMoneyField | "effectiveFrom" | "gross" | "reason" | "bonusAmount" | "bonusNote", string> = {
  effectiveFrom: "Hiệu lực từ",
  baseSalary: "Lương căn bản",
  phoneAllowance: "PC điện thoại",
  travelAllowance: "PC di chuyển",
  mealAllowance: "PC cơm",
  gross: "Gross",
  reason: "Lý do",
  bonusAmount: "Thưởng / Commission",
  bonusNote: "Ghi chú thưởng",
};

export const TAX_FIELD_LABEL = {
  taxCode: "MST cá nhân",
  dependents: "Số người phụ thuộc",
  socialInsuranceNumber: "Số sổ BHXH",
  insuranceSalary: "Mức lương đóng BH",
} as const;

/** Trần mỗi khoản (10 tỷ VND) — chặn gõ nhầm thêm số 0, Gross vẫn nằm gọn trong số an toàn của JS. */
export const MONEY_MAX = 10_000_000_000;
export const DEPENDENTS_MAX = 50;
export const REASON_MAX = 500;

export const SALARY_MSG = {
  forbidden: "Bạn không có quyền xem lương. Chỉ người có vai trò HR hoặc CEO được xem.",
  employeeNotFound: "Không tìm thấy nhân viên",
  reasonRequired: "Nhập lý do thay đổi lương",
  effectiveRequired: "Chọn ngày hiệu lực",
  // OGS-422
  approverNotFound: "Không tìm thấy người duyệt",
  policyTypeInvalid: "Loại chính sách không hợp lệ",
  policyContentRequired: "Nhập nội dung chính sách",
  insuranceKindInvalid: "Loại bảo hiểm không hợp lệ",
  rateInvalid: "Tỷ lệ phải là số phần trăm từ 0 đến 100, tối đa 2 số lẻ",
} as const;

export type SalaryAmounts = Record<SalaryMoneyField, number>;

/** Gross = lương căn bản + PC điện thoại + PC di chuyển + PC cơm. */
export function computeGross(a: SalaryAmounts): number {
  return SALARY_MONEY_FIELDS.reduce((sum, key) => sum + a[key], 0);
}

/**
 * Ô tiền người dùng gõ ("12.000.000", "12,000,000", " 12000000 ") → số nguyên VND. Rỗng → 0 (mặc định 0 theo spec).
 * Có chữ / số âm / số lẻ / vượt MONEY_MAX → null (không hợp lệ).
 */
export function parseMoney(value: unknown): number | null {
  if (typeof value === "number") return Number.isSafeInteger(value) && value >= 0 && value <= MONEY_MAX ? value : null;
  if (value == null) return 0;
  if (typeof value !== "string") return null;
  const raw = value.trim().replace(/[\s.,]/g, "");
  if (!raw) return 0;
  if (!/^\d{1,11}$/.test(raw)) return null;
  const n = Number(raw);
  return n <= MONEY_MAX ? n : null;
}

/** 12000000 → "12.000.000" (kiểu VN). */
export function formatMoney(value: number | null | undefined): string {
  if (value == null) return "";
  return Math.trunc(value)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

/** Giá trị ô đang gõ → chữ đã chấm nghìn (giữ nguyên chữ người dùng gõ nếu không đọc được). */
export function formatMoneyInput(value: string): string {
  const digits = value.replace(/\D/g, "").replace(/^0+(?=\d)/, "");
  return digits ? formatMoney(Number(digits.slice(0, 11))) : "";
}

export interface SalaryRowLike {
  id: string;
  /** "YYYY-MM-DD" */
  effectiveFrom: string;
  /** ISO thời điểm tạo — trùng ngày hiệu lực thì dòng tạo sau đứng trước. */
  createdAt: string;
}

/** Mới nhất trên cùng: hiệu lực từ giảm dần, trùng ngày → tạo sau trước. */
export function sortSalaryRows<T extends SalaryRowLike>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) =>
    a.effectiveFrom === b.effectiveFrom ? b.createdAt.localeCompare(a.createdAt) : b.effectiveFrom.localeCompare(a.effectiveFrom),
  );
}

/** Dòng hiện hành: hiệu lực từ lớn nhất mà ≤ hôm nay (YYYY-MM-DD giờ VN); trùng ngày → dòng tạo sau. Không có → null. */
export function currentSalaryRow<T extends SalaryRowLike>(rows: readonly T[], today: string): T | null {
  return sortSalaryRows(rows.filter((r) => r.effectiveFrom <= today))[0] ?? null;
}

export type SalaryRowStatus = "current" | "upcoming" | "past";

/** Nhãn từng dòng ở bảng lịch sử. */
export function salaryRowStatus(row: SalaryRowLike, currentId: string | null, today: string): SalaryRowStatus {
  if (row.id === currentId) return "current";
  return row.effectiveFrom > today ? "upcoming" : "past";
}

/** Mã nhóm dữ liệu ghi vào nhật ký truy cập (HrAccessLog.section). */
export const HR_ACCESS_SECTIONS = ["SALARY", "TAX_INSURANCE", "EMPLOYEE_LIST", "SALARY_BOARD", "SALARY_POLICY", "INSURANCE_RATE"] as const;
export type HrAccessSection = (typeof HR_ACCESS_SECTIONS)[number];

// ---------- Dữ liệu trả về client (chỉ sau khi server đã kiểm quyền lương) ----------

export interface SalaryRowView {
  id: string;
  effectiveFrom: string;
  baseSalary: number;
  phoneAllowance: number;
  travelAllowance: number;
  mealAllowance: number;
  gross: number;
  reason: string;
  /** Thưởng / commission HR nhập tay (OGS-422) — null = chưa nhập. */
  bonusAmount: number | null;
  bonusNote: string | null;
  /** Người duyệt — chỉ để ghi lại (OGS-422). */
  approvedByName: string | null;
  createdByName: string | null;
  createdAt: string;
}

/** Người chọn được ở ô "Người duyệt" (tài khoản thật, chưa khoá). */
export interface SalaryApproverOption {
  id: string;
  name: string;
}

export interface TaxInsuranceView {
  taxCode: string | null;
  dependents: number;
  socialInsuranceNumber: string | null;
  insuranceSalary: number | null;
  updatedAt: string | null;
}

export interface SalaryPanel {
  employeeId: string;
  /** Hôm nay (giờ VN) — để tab biết dòng nào "sắp áp dụng". */
  today: string;
  /** Dòng hiện hành (null = chưa có dòng nào có hiệu lực). */
  currentId: string | null;
  /** Mới nhất trên cùng. */
  rows: SalaryRowView[];
  taxInsurance: TaxInsuranceView;
  /** Ô chọn người duyệt khi thêm mức lương (OGS-422). */
  approvers: SalaryApproverOption[];
}

/** Cột lương cho file Excel (lương hiện hành + thuế / BH) của từng NV. */
export interface SalaryExportColumns {
  effectiveFrom: string | null;
  baseSalary: number | null;
  phoneAllowance: number | null;
  travelAllowance: number | null;
  mealAllowance: number | null;
  gross: number | null;
  taxCode: string | null;
  dependents: number | null;
  socialInsuranceNumber: string | null;
  insuranceSalary: number | null;
}
