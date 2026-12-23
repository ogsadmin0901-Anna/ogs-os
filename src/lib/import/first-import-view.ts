// Phần HIỂN THỊ của tab Nhập dữ liệu lần đầu (OGS-206) — THUẦN, không kéo bộ đọc file / DB vào trình duyệt: nguồn, trạng thái, kiểu dòng /
// lý do / tổng, file mẫu. Luật phân loại: first-import-model.ts. Dữ liệu màn hình: first-import-db.ts (loadFirstImport).

/** 5 nguồn của Mockup V6.3 (W12). Lần này chỉ SALES Master (Khách hàng) làm được; 4 nguồn còn lại hiện "Chưa làm", không có nút tải. */
export const FIRST_IMPORT_SOURCES = ["salesMaster", "hrMaster", "finOperations", "financialModel", "commercial"] as const;
export type FirstImportSource = (typeof FIRST_IMPORT_SOURCES)[number];
export const AVAILABLE_SOURCES: readonly FirstImportSource[] = ["salesMaster"];

/** Trạng thái nguồn trong bảng: Chờ đối chiếu · Đã đối chiếu (có lô Chờ xác nhận) · Đã nhập · Chưa làm. */
export type SourceStatus = "waiting" | "reconciled" | "imported" | "notStarted";

export function sourceStatus(source: FirstImportSource, s: { imported: boolean; pending: boolean }): SourceStatus {
  if (!AVAILABLE_SOURCES.includes(source)) return "notStarted";
  if (s.imported) return "imported";
  return s.pending ? "reconciled" : "waiting";
}


/** Nhóm lý do (chip): thiếu ô bắt buộc · sai định dạng · trùng khách đã có · trùng trong file. */
export type FirstImportReasonKind = "missing" | "format" | "duplicate" | "duplicateFile";

/** 1 lý do lệch: nhóm + mã câu (messages components.dataHub.import.reason.<key>) + tham số. */
export interface FirstImportReason {
  kind: FirstImportReasonKind;
  key: string;
  vars?: Record<string, string | number>;
}

/** 1 dòng của file — bảng xem trước + lưu trong lô (ImportBatch.summary). */
export interface FirstImportEntry {
  rowNumber: number;
  code: string;
  name: string;
  owner: string;
  source: string;
  contact: string;
  valid: boolean;
  reasons: FirstImportReason[];
}


export interface FirstImportTotals {
  rows: number;
  valid: number;
  invalid: number;
}


/** File mẫu (CSV, UTF-8 có BOM) — đúng các cột mẫu Nhập khách OGS-92 (tab "Customer & Deal Reference"). */
export const TEMPLATE_HEADERS: readonly string[] = [
  "Customer_ID",
  "Tên khách hàng",
  "Ngành / Industry",
  "Phụ trách / Account Owner",
  "Đầu mối KH / Client contact",
  "Nguồn deal / Deal Source",
];

/** Nội dung file mẫu (cột = REFERENCE_COLUMNS của OGS-92 — test first-import-model.test.ts so khớp). */
export function templateCsv(): string {
  return `\uFEFF${TEMPLATE_HEADERS.join(",")}\r\n`;
}


/** Lỗi nghiệp vụ có mã câu (messages components.dataHub.import.error.<key>). */
export interface FirstImportIssue {
  key: string;
  vars?: Record<string, string | number>;
}


// ---------- Dữ liệu màn hình (first-import-db.ts loadFirstImport) ----------

export interface FirstImportBatchView {
  code: string;
  fileName: string;
  uploadedAt: string;
  uploadedBy: string;
  totals: FirstImportTotals;
  entries: FirstImportEntry[];
}

export interface FirstImportImportedView {
  code: string;
  fileName: string;
  at: string;
  by: string;
  totals: FirstImportTotals;
  created: number;
}

export interface FirstImportView {
  space: { id: string; name: string } | null;
  imported: FirstImportImportedView | null;
  pending: FirstImportBatchView[];
}

/** Khách chặn hoàn tác: detail = "edited" (đã bị sửa sau khi nhập) hoặc bảng.cột đang trỏ tới. */
export interface UndoBlockerView {
  code: string;
  name: string;
  detail: string;
}
