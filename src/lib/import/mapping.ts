// FILE CẤU HÌNH GHÉP CỘT + BẢNG ĐỔI GIÁ TRỊ CŨ của công cụ import một lần (OGS-70 DATA-02).
//
// ⚠️ Tên cột dưới đây là TÊN GIẢ (spec G1 — chưa có tên cột thật). Trước khi import thật, OGS sửa `header` / `aliases` cho
// khớp dòng tiêu đề của từng Sheet. Ghép theo TÊN cột (bỏ dấu, không phân biệt hoa thường, gộp khoảng trắng) — thứ tự cột
// không quan trọng, cột lạ bị bỏ qua. Nếu Sheet thật gộp nhiều trường vào 1 cột thì phải sửa bộ nhập (sales.ts / hr.ts),
// không chỉ sửa file này.
//
// Thêm nguồn mới (FIN Operations / Financial Model sau OGS-69): thêm 1 mục vào IMPORT_SOURCES + 1 bộ nhập, không sửa khung.

import type { SourceKey } from "@/lib/import/types";

export interface ColumnSpec<F extends string = string> {
  /** Trường OS mà cột này đổ vào. */
  field: F;
  /** Tên cột trên Sheet. */
  header: string;
  /** Tên khác chấp nhận cho cùng cột. */
  aliases?: readonly string[];
  /** Thiếu cột này trên Sheet → dừng trước khi tạo lô, không ghi gì. */
  required?: boolean;
}

export interface SheetSpec<F extends string = string> {
  /** Tên sheet (tab) trong file xlsx; file csv thì tên file "<file> - <sheet>.csv". */
  sheet: string;
  columns: readonly ColumnSpec<F>[];
}

export interface SourceSpec {
  source: SourceKey;
  /** Tên file không đuôi trong thư mục: SALES.xlsx hoặc "SALES - Khách hàng.csv"… */
  file: string;
  /** Nhãn hiển thị. */
  label: string;
}

// ---------- SALES → khách hàng / deal CRM ----------

export type SalesCustomerField = "code" | "name" | "phone" | "email" | "company" | "address" | "province" | "owner";
export type SalesDealField = "code" | "title" | "customerCode" | "value" | "leadDate" | "status" | "owner" | "lossReason" | "note";

export const SALES_CUSTOMER_SHEET: SheetSpec<SalesCustomerField> = {
  sheet: "Khách hàng",
  columns: [
    { field: "code", header: "Mã KH", aliases: ["Mã khách hàng"], required: true },
    { field: "name", header: "Tên khách hàng", required: true },
    { field: "phone", header: "Số điện thoại", aliases: ["SĐT"] },
    { field: "email", header: "Email" },
    { field: "company", header: "Công ty" },
    { field: "address", header: "Địa chỉ" },
    { field: "province", header: "Tỉnh/Thành" },
    { field: "owner", header: "Người phụ trách", aliases: ["PIC"] },
  ],
};

export const SALES_DEAL_SHEET: SheetSpec<SalesDealField> = {
  sheet: "Deal",
  columns: [
    { field: "code", header: "Mã deal", required: true },
    { field: "title", header: "Tên deal", required: true },
    { field: "customerCode", header: "Mã KH", aliases: ["Mã khách hàng"], required: true },
    { field: "value", header: "Giá trị (VND)", aliases: ["Giá trị"], required: true },
    { field: "leadDate", header: "Ngày nhận lead", required: true },
    { field: "status", header: "Trạng thái", required: true },
    { field: "owner", header: "Người phụ trách", aliases: ["PIC"] },
    { field: "lossReason", header: "Lý do mất" },
    { field: "note", header: "Ghi chú" },
  ],
};

// ---------- HR → nhân sự (+ phòng ban có sẵn) + hợp đồng ----------

export type HrEmployeeField =
  | "code" | "fullName" | "workEmail" | "department" | "jobTitle" | "employmentType" | "status" | "startDate"
  | "contractNumber" | "contractStart" | "contractEnd";

export const HR_EMPLOYEE_SHEET: SheetSpec<HrEmployeeField> = {
  sheet: "Nhân sự",
  columns: [
    { field: "code", header: "Mã NV", aliases: ["Mã nhân viên"], required: true },
    { field: "fullName", header: "Họ tên", aliases: ["Họ và tên"], required: true },
    { field: "workEmail", header: "Email công ty" },
    { field: "department", header: "Phòng ban", required: true },
    { field: "jobTitle", header: "Chức vụ", required: true },
    { field: "employmentType", header: "Loại nhân sự", required: true },
    { field: "status", header: "Trạng thái", required: true },
    { field: "startDate", header: "Ngày vào làm" },
    { field: "contractNumber", header: "Số HĐ" },
    { field: "contractStart", header: "Ngày bắt đầu HĐ" },
    { field: "contractEnd", header: "Ngày kết thúc HĐ" },
  ],
};

export const IMPORT_SOURCES: Record<SourceKey, SourceSpec & { sheets: readonly SheetSpec[] }> = {
  SALES: { source: "SALES", file: "SALES", label: "SALES (khách / deal CRM)", sheets: [SALES_CUSTOMER_SHEET, SALES_DEAL_SHEET] },
  HR: { source: "HR", file: "HR", label: "HR (nhân sự / hợp đồng)", sheets: [HR_EMPLOYEE_SHEET] },
};

/** Thứ tự chạy các nguồn trong 1 lô. */
export const SOURCE_ORDER: readonly SourceKey[] = ["SALES", "HR"];

// ---------- Chuẩn mã (giữ mã Sheet làm mã chính thức; lệch chuẩn → không nhập, báo cáo) ----------

export const CODE_RULES = {
  /** Cùng dạng mã OS cấp (src/lib/crm/codes.ts — CUS001…). */
  CUSTOMER: { pattern: /^CUS\d{3,}$/, example: "CUS001" },
  /** Cùng dạng mã OS cấp (src/lib/crm/deal-model.ts — DEAL001…). */
  DEAL: { pattern: /^DEAL\d{3,}$/, example: "DEAL001" },
  /** OS chưa có chuẩn mã NV — tạm "NV" + ít nhất 3 số. OGS sửa nếu Sheet thật dùng dạng khác. */
  EMPLOYEE: { pattern: /^NV\d{3,}$/, example: "NV001" },
} as const;

// ---------- Bảng đổi giá trị cũ (so khớp bỏ dấu, không phân biệt hoa thường, bỏ khoảng trắng quanh "/") ----------

/** Phòng ban tên cũ → tên phòng ban trong OS. Phòng ban phải CÓ SẴN trong OS — công cụ không tự tạo (spec G3). */
export const HR_DEPARTMENT_VALUES: Record<string, string> = {
  "Ban điều hành": "BOD",
  "Kế toán": "FIN",
  "Kinh doanh": "Commercial Operation",
};

/** Trạng thái nhân sự cũ → OS (Thử việc / Đang làm / Nghỉ việc). "Leave" = Nghỉ việc (spec G2). */
export const HR_STATUS_VALUES: Record<string, "PROBATION" | "ACTIVE" | "RESIGNED"> = {
  "Probation": "PROBATION",
  "Thử việc": "PROBATION",
  "Active": "ACTIVE",
  "Đang làm": "ACTIVE",
  "Leave": "RESIGNED",
  "Nghỉ việc": "RESIGNED",
};

export type ContractTypeValue = "PROBATION" | "OFFICIAL" | "SEASONAL" | "INTERN" | "COLLABORATOR";

/** Loại nhân sự cũ → loại hợp đồng OS. */
export const HR_EMPLOYMENT_TYPE_VALUES: Record<string, ContractTypeValue> = {
  "Full-time": "OFFICIAL",
  "Chính thức": "OFFICIAL",
  "Probation": "PROBATION",
  "Thử việc": "PROBATION",
  "Seasonal": "SEASONAL",
  "Thời vụ": "SEASONAL",
  "Freelancer": "COLLABORATOR",
  "Cộng tác viên": "COLLABORATOR",
  "Intern": "INTERN",
  "Internship": "INTERN",
  "Thực tập": "INTERN",
};

/** Luật ghép 2 cột (thắng bảng trên): Loại nhân sự Freelancer + Chức vụ Internship → loại hợp đồng Thực tập (spec G2). */
export const HR_CONTRACT_RULES: readonly { employmentType: string; jobTitle: string; contractType: ContractTypeValue }[] = [
  { employmentType: "Freelancer", jobTitle: "Internship", contractType: "INTERN" },
];

/** Trạng thái deal cũ → Pipeline Stage của space CRM (theo tên). Giá trị không có ở đây → khớp thẳng tên stage. */
export const SALES_STAGE_VALUES: Record<string, string> = {
  "Pitching": "Pitching",
  "Dealing contract": "Dealing contract",
  "Pending": "Pending",
  "Sign off": "Sign off",
  "Active": "Active",
  "Inactive/ Closed": "Inactive/ Closed",
  "Cancel": "Cancel",
};

/** Trạng thái ghi chung không phân biệt được → KHÔNG nhập deal, đưa vào sheet "Chờ OGS duyệt" (không mặc định Lost). */
export const SALES_PENDING_REVIEW_VALUES: readonly string[] = ["Pending/ Cancel"];
