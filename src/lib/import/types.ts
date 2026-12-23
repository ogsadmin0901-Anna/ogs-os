// Kiểu dùng chung của công cụ import một lần (OGS-70 DATA-02) — THUẦN, không đụng DB.

/** Nguồn dữ liệu (1 file Google Sheet tải về). FIN_OPS / FIN_MODEL thêm sau OGS-69. */
export type SourceKey = "SALES" | "HR";

/**
 * Loại bản ghi OS do import tạo — mỗi loại có 1 dòng ImportRecord. CUSTOMER_CONTACT: đầu mối chính của khách (OGS-92).
 * PROJECT: dự án (space_project) · PROJECT_CUSTOMER: liên kết khách–dự án (crm_customer_project, entityId = id dự án) — OGS-112.
 */
export type EntityType = "CUSTOMER" | "CUSTOMER_CONTACT" | "DEAL" | "EMPLOYEE" | "EMPLOYEE_CONTRACT" | "PROJECT" | "PROJECT_CUSTOMER";

/** Kết quả 1 dòng nguồn. */
export type RowOutcome = "IMPORTED" | "ALREADY" | "REJECTED" | "PENDING";

/**
 * Nhóm lý do không nhập — mỗi nhóm 1 sheet báo cáo (trừ INVALID chỉ nằm ở "Dòng không nhập"):
 * DUPLICATE mã / tên trùng · NONSTANDARD mã lệch chuẩn · MISSING_RELATION quan hệ thiếu · INVALID dữ liệu sai / thiếu ·
 * PENDING_REVIEW dòng ghi chung "Pending/ Cancel" chờ OGS duyệt.
 */
export type IssueKind = "DUPLICATE" | "NONSTANDARD" | "MISSING_RELATION" | "INVALID" | "PENDING_REVIEW";

export interface RowIssue {
  kind: IssueKind;
  reason: string;
}

/** 1 dòng trong báo cáo (dòng không nhập / chờ duyệt). */
export interface ReportRow {
  source: SourceKey;
  sheet: string;
  /** Số dòng trên Sheet (dòng tiêu đề = 1). */
  rowNumber: number;
  code: string | null;
  /** Tên hiển thị (tên khách / deal / nhân sự) — để người duyệt dễ tìm. */
  name: string | null;
  outcome: "REJECTED" | "PENDING";
  issues: RowIssue[];
}

/** Số liệu 1 sheet: read = imported + already + rejected + pending. */
export interface SheetStats {
  source: SourceKey;
  sheet: string;
  read: number;
  imported: number;
  already: number;
  rejected: number;
  pending: number;
}

/** Tổng tiền 1 tháng (SALES — giá trị deal theo tháng nhận lead). diff = sheet − imported − already − rejected − pending. */
export interface MoneyMonth {
  /** "2026-03" hoặc "(không rõ tháng)". */
  month: string;
  sheet: number;
  /** Đọc lại từ OS (deal lô này vừa tạo), không phải số tính trên file. */
  imported: number;
  already: number;
  rejected: number;
  pending: number;
  diff: number;
}

/** Kết quả 1 nguồn trong lô. */
export interface SourceResult {
  source: SourceKey;
  status: "DONE" | "FAILED";
  sheets: SheetStats[];
  money: MoneyMonth[];
  rows: ReportRow[];
  /** Số bản ghi OS đã tạo theo loại. */
  created: Partial<Record<EntityType, number>>;
  error: string | null;
}

/** PENDING / CANCELLED: chỉ lô Nhập dữ liệu lần đầu (OGS-206 — Chờ xác nhận / Đã huỷ). */
export type BatchStatus = "RUNNING" | "DONE" | "FAILED" | "ROLLED_BACK" | "PENDING" | "CANCELLED";

export const BATCH_STATUS_LABEL: Record<BatchStatus, string> = {
  RUNNING: "Đang chạy",
  DONE: "Xong",
  FAILED: "Lỗi",
  ROLLED_BACK: "Đã hoàn tác",
  PENDING: "Chờ xác nhận",
  CANCELLED: "Đã huỷ",
};

/** Lưu vào ImportBatch.summary + dựng báo cáo Excel. */
export interface BatchSummary {
  code: string;
  status: BatchStatus;
  startedAt: string;
  finishedAt: string | null;
  createdBy: string;
  sources: SourceResult[];
  error: string | null;
}
