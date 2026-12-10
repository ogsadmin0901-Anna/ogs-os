// Phần HIỂN THỊ của màn "Nhập khách" (OGS-92; tên tab lấy của OGS-91 — sales-reference-view.ts) — THUẦN, không đụng node / DB:
// dùng được cả ở trình duyệt
// (bảng xem trước, lịch sử lô) và ở route tải báo cáo đối soát.

import { ciText, type CiLocale, type CiTranslator } from "@/lib/import/customer-import-i18n";
import { REFERENCE_SHEET_NAME } from "@/lib/import/sales-reference-view";

export { REFERENCE_SHEET_NAME };

/** Loại lô (import_batch.kind) của màn Nhập khách — chế độ chỉ nhập khách, không tạo deal / project. */
export const CUSTOMER_IMPORT_KIND = "CUSTOMERS_ONLY";

/** Trang Cài đặt CRM → Nhập khách. */
export const customerImportHref = (spaceId: string) => `/spaces/${spaceId}/settings/customer-import`;
/** Route tải báo cáo đối soát (xlsx) của 1 lô. */
export const customerImportReportHref = (spaceId: string, code: string) =>
  `/api/spaces/${encodeURIComponent(spaceId)}/customer-import/${encodeURIComponent(code)}/report`;

/** Lý do / cảnh báo: mã câu + tham số — dịch bằng ciText (customer-import-i18n.ts). */
export interface Issue {
  key: string;
  vars?: Record<string, string | number>;
}

/** Tạo · Bỏ qua · Lỗi (spec mục 7). Lô đã nhập: CREATE = đã tạo. */
export type EntryAction = "CREATE" | "SKIP" | "ERROR";

/** 1 khách nguồn — bảng xem trước, lịch sử lô, báo cáo đối soát (lưu trong ImportBatch.summary). */
export interface ReferenceEntry {
  /** Mã trong file (Customer_ID). */
  sourceCode: string;
  /** Mã trên OS: khách tạo (= mã file) / khách đã có bị trùng mã; null = không có. */
  osCode: string | null;
  name: string;
  /** Các dòng dự án gộp vào khách này (số dòng trên Sheet). */
  rowNumbers: number[];
  action: EntryAction;
  /** Lý do Lỗi / Bỏ qua. */
  reasons: Issue[];
  /** Cảnh báo không chặn (Ngành không khớp danh mục…). */
  warnings: Issue[];
  /** Hồ sơ đã có trên OS bị trùng (mã – tên); null = không trùng. */
  duplicate: string | null;
  /** Phụ trách: chữ trong file + tên người ghép được (null = không ghép được / trống). */
  owner: { raw: string; matched: string | null };
  /** Nguồn lead: chữ trong file + tên nguồn OS ghép được. */
  leadSource: { raw: string; matched: string | null };
  /** Đầu mối (nhập đúng như file). */
  contact: string | null;
}

export interface ReferenceTotals {
  /** Số dòng dự án đọc được trên tab (bỏ dòng trống hẳn). */
  rows: number;
  customers: number;
  create: number;
  skip: number;
  error: number;
}

export function totalsOf(rowCount: number, entries: readonly Pick<ReferenceEntry, "action">[]): ReferenceTotals {
  const t: ReferenceTotals = { rows: rowCount, customers: entries.length, create: 0, skip: 0, error: 0 };
  for (const e of entries) {
    if (e.action === "CREATE") t.create++;
    else if (e.action === "SKIP") t.skip++;
    else t.error++;
  }
  return t;
}

/** Lưu vào ImportBatch.summary của lô Nhập khách. */
export interface CustomerImportSummary {
  kind: typeof CUSTOMER_IMPORT_KIND;
  totals: ReferenceTotals;
  entries: ReferenceEntry[];
}

export type CustomerBatchStatus = "DONE" | "ROLLED_BACK" | "RUNNING" | "FAILED";

/** 1 lô trong lịch sử (màn hình + báo cáo). */
export interface CustomerBatchView {
  code: string;
  fileName: string;
  status: CustomerBatchStatus;
  confirmedBy: string;
  /** ISO */
  confirmedAt: string | null;
  rolledBackBy: string | null;
  rolledBackAt: string | null;
  totals: ReferenceTotals;
}

/** "2026-12-09T03:05:00Z" → "09/12/2026 10:05" (giờ VN). */
export function vnDateTimeText(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(new Date(iso).getTime() + 7 * 3_600_000).toISOString();
  return `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)} ${d.slice(11, 16)}`;
}

/** Ô chữ bắt đầu bằng = + - @ → thêm ' ở đầu để Excel không chạy như công thức (spec mục 7). */
export function escapeFormula<T>(value: T): T | string {
  return typeof value === "string" && /^[=+\-@]/.test(value) ? `'${value}` : value;
}

/** Phụ trách hiển thị: tên người ghép được · "Không ghép được (chữ trong file)" · "—". */
export function ownerText(e: Pick<ReferenceEntry, "owner">, t: CiTranslator): string {
  if (e.owner.matched) return e.owner.matched;
  return e.owner.raw ? t("owner.unmatched", { raw: e.owner.raw }) : "—";
}

export function leadSourceText(e: Pick<ReferenceEntry, "leadSource">, t: CiTranslator): string {
  if (e.leadSource.matched) return e.leadSource.matched;
  return e.leadSource.raw ? t("source.unmatched", { raw: e.leadSource.raw }) : "—";
}

export const issueText = (issues: readonly Issue[], t: CiTranslator) => issues.map((i) => t(i.key, i.vars)).join("; ");

type Cell = string | number;

/**
 * Nội dung file Excel đối soát: sheet thông tin lô + sheet đối soát (mỗi khách nguồn 1 dòng: mã trong file, mã trên OS, tên, phụ trách,
 * Nguồn lead, kết quả, lý do). MỌI ô chữ đã thoát công thức.
 */
export function reconcileSheets(b: CustomerBatchView, entries: readonly ReferenceEntry[], locale: CiLocale): { name: string; rows: Cell[][]; widths: number[] }[] {
  const t = ciText(locale);
  const info: Cell[][] = [
    [t("report.batch"), b.code],
    [t("report.file"), b.fileName],
    [t("report.tab"), REFERENCE_SHEET_NAME],
    [t("report.confirmedBy"), b.confirmedBy],
    [t("report.confirmedAt"), vnDateTimeText(b.confirmedAt)],
    [t("report.status"), t(`status.${b.status}`)],
    [t("report.rolledBack"), b.rolledBackAt ? `${b.rolledBackBy ?? ""} · ${vnDateTimeText(b.rolledBackAt)}` : "—"],
    [],
    [t("report.rows"), b.totals.rows],
    [t("report.customers"), b.totals.customers],
    [t("report.created"), b.totals.create],
    [t("report.skipped"), b.totals.skip],
  ];
  const detail: Cell[][] = [[
    t("col.sourceCode"), t("col.osCode"), t("col.name"), t("col.owner"), t("col.leadSource"), t("col.result"), t("col.reason"),
  ]];
  for (const e of entries) {
    detail.push([
      e.sourceCode, e.osCode ?? "", e.name, ownerText(e, t), leadSourceText(e, t),
      t(e.action === "CREATE" ? "result.created" : e.action === "SKIP" ? "action.SKIP" : "action.ERROR"),
      [issueText(e.reasons, t), issueText(e.warnings, t)].filter(Boolean).join("; "),
    ]);
  }
  const escape = (rows: Cell[][]) => rows.map((r) => r.map((c) => escapeFormula(c)));
  const widths = (rows: Cell[][]) => {
    const w: number[] = [];
    for (const r of rows) r.forEach((c, i) => { w[i] = Math.min(80, Math.max(w[i] ?? 8, String(c).length + 2)); });
    return w;
  };
  return [
    { name: t("report.sheetReconcile"), rows: escape(detail), widths: widths(detail) },
    { name: t("report.sheetInfo"), rows: escape(info), widths: widths(info) },
  ];
}

/** Tên file báo cáo: "<mã lô>-doi-soat.xlsx". */
export const reportFileName = (code: string) => `${code.replace(/[^A-Za-z0-9-]/g, "")}-doi-soat.xlsx`;
