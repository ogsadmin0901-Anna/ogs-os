// Phần HIỂN THỊ của luồng nhập khách từ SALES Sheet (OGS-91) — THUẦN, không đụng node / DB: dùng được cả ở trình duyệt
// (bảng xem trước, bảng đối soát, file Excel đối soát tải về).

export const REFERENCE_SHEET_NAME = "Customer & Deal Reference";

/** Trang nhập (chọn file, xem trước, xác nhận, các lô đã nhập) trong space CRM. */
export const salesSheetImportHref = (spaceId: string) => `/spaces/${spaceId}/customers/import-sales-sheet`;
/** Trang đối soát của 1 lô. */
export const salesSheetBatchHref = (spaceId: string, code: string) => `${salesSheetImportHref(spaceId)}/${encodeURIComponent(code)}`;

export type EntryStatus = "NEW" | "IMPORTED" | "ALREADY" | "CONFLICT";

export const ENTRY_STATUS_LABEL: Record<EntryStatus, string> = {
  NEW: "Tạo mới",
  IMPORTED: "Đã nhập",
  ALREADY: "Đã có, bỏ qua",
  CONFLICT: "Xung đột",
};

/** 1 khách nguồn — dùng cho bảng xem trước, bảng đối soát, báo cáo Excel (lưu trong ImportBatch.summary). */
export interface ReferenceEntry {
  sourceCode: string;
  /** Mã KH trên OS: khách đã nhập / đã có; null = xung đột (không nhập). */
  osCode: string | null;
  name: string;
  rowNumbers: number[];
  status: EntryStatus;
  /** Lý do xung đột / bỏ qua. */
  reasons: string[];
  /** Cảnh báo (ô để trống vì không khớp danh mục…). */
  warnings: string[];
}

export interface ReferenceTotals {
  /** Số dòng đọc được trên tab (bỏ dòng trống hẳn). */
  rows: number;
  customers: number;
  created: number;
  already: number;
  conflict: number;
  warnings: number;
}

export function totalsOf(rowCount: number, entries: readonly ReferenceEntry[]): ReferenceTotals {
  const t: ReferenceTotals = { rows: rowCount, customers: entries.length, created: 0, already: 0, conflict: 0, warnings: 0 };
  for (const e of entries) {
    if (e.status === "NEW" || e.status === "IMPORTED") t.created++;
    else if (e.status === "ALREADY") t.already++;
    else t.conflict++;
    if (e.warnings.length) t.warnings++;
  }
  return t;
}

// ---------- Lô đã nhập (ImportBatch.summary) + báo cáo đối soát ----------

export const REFERENCE_BATCH_KIND = "CRM_SALES_REFERENCE";

/** Lưu vào ImportBatch.summary của lô nhập từ SALES Sheet. */
export interface ReferenceBatchSummary {
  kind: typeof REFERENCE_BATCH_KIND;
  spaceId: string;
  fileName: string;
  createdById: string;
  totals: ReferenceTotals;
  entries: ReferenceEntry[];
  /** Nguồn lead đã thêm vào danh mục ở lô này. */
  addedLeadSources: string[];
}

export interface ReferenceBatchView extends ReferenceBatchSummary {
  code: string;
  createdBy: string;
  /** ISO */
  startedAt: string;
  finishedAt: string | null;
}

/** "2026-12-09T03:05:00Z" → "09/12/2026 10:05" (giờ VN). */
export function vnDateTimeText(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(new Date(iso).getTime() + 7 * 3_600_000).toISOString();
  return `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)} ${d.slice(11, 16)}`;
}

/** "3, 4, 5" */
export const rowNumbersText = (rows: readonly number[]) => rows.join(", ");

type Cell = string | number;

/** Nội dung file Excel đối soát: sheet "Tổng quan" + sheet "Đối soát" (mỗi khách nguồn 1 dòng). */
export function reconcileSheets(b: ReferenceBatchView): { name: string; rows: Cell[][]; widths: number[] }[] {
  const t = b.totals;
  const overview: Cell[][] = [
    ["Mã lô", b.code],
    ["Thời gian", vnDateTimeText(b.finishedAt ?? b.startedAt)],
    ["Người nhập", b.createdBy],
    ["File", b.fileName],
    ["Tab", REFERENCE_SHEET_NAME],
    [],
    ["Số dòng đọc", t.rows],
    ["Số khách (gộp theo Customer_ID)", t.customers],
    ["Đã nhập", t.created],
    ["Đã có, bỏ qua", t.already],
    ["Xung đột", t.conflict],
    ["Khách có cảnh báo", t.warnings],
    [],
    ["Nguồn lead đã thêm", b.addedLeadSources.join(", ") || "(không)"],
  ];
  const detail: Cell[][] = [["Mã nguồn", "Mã OS", "Tên", "Số dòng gộp", "Dòng trên Sheet", "Kết quả", "Lý do", "Cảnh báo"]];
  for (const e of b.entries) {
    detail.push([e.sourceCode, e.osCode ?? "", e.name, e.rowNumbers.length, rowNumbersText(e.rowNumbers), ENTRY_STATUS_LABEL[e.status], e.reasons.join("; "), e.warnings.join("; ")]);
  }
  const widths = (rows: Cell[][]) => {
    const w: number[] = [];
    for (const r of rows) r.forEach((c, i) => { w[i] = Math.min(80, Math.max(w[i] ?? 8, String(c).length + 2)); });
    return w;
  };
  return [
    { name: "Tổng quan", rows: overview, widths: widths(overview) },
    { name: "Đối soát", rows: detail, widths: widths(detail) },
  ];
}
