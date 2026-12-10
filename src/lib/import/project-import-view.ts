// Phần HIỂN THỊ của màn "Nhập dự án" (Cài đặt space → Nhập dự án, OGS-112) — THUẦN, không đụng node / DB: dùng được cả ở trình duyệt
// (bảng xem trước, lịch sử lô) lẫn route tải báo cáo đối soát. Chữ VI / EN: project-import-i18n.ts.

import { piText, type PiLocale, type PiTranslator } from "@/lib/import/project-import-i18n";
import { escapeFormula, vnDateTimeText, type Issue } from "@/lib/import/customer-import-view";
import { REFERENCE_SHEET_NAME } from "@/lib/import/sales-reference-view";

export { escapeFormula, vnDateTimeText, REFERENCE_SHEET_NAME, type Issue };

/** Loại lô (import_batch.kind) của màn Nhập dự án — chỉ tạo dự án + liên kết khách, không tạo / sửa khách, không tạo deal. */
export const PROJECT_IMPORT_KIND = "PROJECTS_SALES";

/** Trang Cài đặt space → Nhập dự án. */
export const projectImportHref = (spaceId: string) => `/spaces/${spaceId}/settings/project-import`;
/** Route tải báo cáo đối soát (xlsx) của 1 lô. */
export const projectImportReportHref = (spaceId: string, code: string) =>
  `/api/spaces/${encodeURIComponent(spaceId)}/project-import/${encodeURIComponent(code)}/report`;

/** Tạo · Lỗi. Không có "Bỏ qua": mã đã có trên OS là Lỗi (không ghi đè, không tự bỏ dòng — spec mục 7). Lô đã nhập: CREATE = đã tạo. */
export type ProjectEntryAction = "CREATE" | "ERROR";

/** 1 dòng nguồn = 1 dự án — bảng xem trước, lịch sử lô, báo cáo đối soát (lưu trong ImportBatch.summary). */
export interface ProjectEntry {
  /** Số dòng trên tab (dòng 1 = dòng đầu của tab). */
  rowNumber: number;
  /** Project_ID trong file — cũng là mã dự án trên OS khi tạo. */
  projectCode: string;
  /** Tên dự án sẽ tạo ("Tên khách – Dịch vụ"). */
  name: string;
  /** Customer_ID + tên khách trong file. */
  customerCode: string;
  customerName: string;
  /** Khách tìm được trong space CRM ("CUS001 – Couple TX"); null = không tìm được. */
  customerMatched: string | null;
  /** Dịch vụ: chữ trong file + tên trong danh mục Service Category (null = không có trong danh mục / trống). */
  service: { raw: string; matched: string | null };
  /** PIC: chữ trong file + tên người ghép được (null = không ghép được / trống). */
  owner: { raw: string; matched: string | null };
  action: ProjectEntryAction;
  /** Lý do Lỗi (xung đột của dòng). */
  reasons: Issue[];
  /** Cảnh báo không chặn. */
  warnings: Issue[];
}

export interface ProjectTotals {
  /** Số dòng dữ liệu đọc được trên tab (bỏ dòng trống hẳn) = số dự án nguồn. */
  rows: number;
  create: number;
  error: number;
}

export function projectTotalsOf(entries: readonly Pick<ProjectEntry, "action">[]): ProjectTotals {
  const t: ProjectTotals = { rows: entries.length, create: 0, error: 0 };
  for (const e of entries) {
    if (e.action === "CREATE") t.create++;
    else t.error++;
  }
  return t;
}

/** Kết quả đọc lại sau khi ghi (cùng transaction): số dự án đọc lại khớp mã / khách / dịch vụ / PIC với file. */
export interface ProjectReconcile {
  expected: number;
  matched: number;
}

/** Lưu vào ImportBatch.summary của lô Nhập dự án. */
export interface ProjectImportSummary {
  kind: typeof PROJECT_IMPORT_KIND;
  /** Space CRM tra khách + danh mục dịch vụ. */
  crmSpace: { id: string; label: string };
  totals: ProjectTotals;
  reconcile: ProjectReconcile;
  /** Bộ đếm PRJ của space sau khi nhập (dự án tạo tay kế tiếp lấy số này + 1). */
  counterAfter: number;
  entries: ProjectEntry[];
}

export type ProjectBatchStatus = "DONE" | "ROLLED_BACK" | "RUNNING" | "FAILED";

/** 1 lô trong lịch sử (màn hình + báo cáo). */
export interface ProjectBatchView {
  code: string;
  fileName: string;
  status: ProjectBatchStatus;
  confirmedBy: string;
  /** ISO */
  confirmedAt: string | null;
  rolledBackBy: string | null;
  rolledBackAt: string | null;
  crmSpace: string;
  totals: ProjectTotals;
  reconcile: ProjectReconcile;
  counterAfter: number | null;
}

/** Khách hiển thị: "CUS001 – Couple TX" · "Không tìm được (CUS001 – tên trong file)" · "—". */
export function customerText(e: Pick<ProjectEntry, "customerMatched" | "customerCode" | "customerName">, t: PiTranslator): string {
  if (e.customerMatched) return e.customerMatched;
  const raw = [e.customerCode, e.customerName].filter(Boolean).join(" – ");
  return raw ? t("customer.unmatched", { raw }) : "—";
}

export function serviceText(e: Pick<ProjectEntry, "service">, t: PiTranslator): string {
  if (e.service.matched) return e.service.matched;
  return e.service.raw ? t("service.unmatched", { raw: e.service.raw }) : "—";
}

export function ownerText(e: Pick<ProjectEntry, "owner">, t: PiTranslator): string {
  if (e.owner.matched) return e.owner.matched;
  return e.owner.raw ? t("owner.unmatched", { raw: e.owner.raw }) : t("owner.blank");
}

export const issueText = (issues: readonly Issue[], t: PiTranslator) => issues.map((i) => t(i.key, i.vars)).join("; ");

type Cell = string | number;

/**
 * Nội dung file Excel đối soát: sheet đối soát (mỗi dự án nguồn 1 dòng: dòng, Project_ID, mã trên OS, tên, khách, dịch vụ, PIC,
 * trạng thái, kết quả, lý do) + sheet thông tin lô (số dòng, đối soát x/y, bộ đếm PRJ). MỌI ô chữ đã thoát công thức.
 */
export function projectReconcileSheets(b: ProjectBatchView, entries: readonly ProjectEntry[], locale: PiLocale): { name: string; rows: Cell[][]; widths: number[] }[] {
  const t = piText(locale);
  const info: Cell[][] = [
    [t("report.batch"), b.code],
    [t("report.file"), b.fileName],
    [t("report.tab"), REFERENCE_SHEET_NAME],
    [t("report.crmSpace"), b.crmSpace],
    [t("report.confirmedBy"), b.confirmedBy],
    [t("report.confirmedAt"), vnDateTimeText(b.confirmedAt)],
    [t("report.status"), t(`status.${b.status}`)],
    [t("report.rolledBack"), b.rolledBackAt ? `${b.rolledBackBy ?? ""} · ${vnDateTimeText(b.rolledBackAt)}` : "—"],
    [],
    [t("report.rows"), b.totals.rows],
    [t("report.created"), b.totals.create],
    [t("report.reconcile"), `${b.reconcile.matched}/${b.reconcile.expected}`],
    [t("report.counter"), b.counterAfter == null ? "—" : t("report.counterValue", { value: b.counterAfter, next: nextCodeText(b.counterAfter) })],
    [t("report.statusNote"), t("status.defaultNote")],
  ];
  const detail: Cell[][] = [[
    t("col.row"), t("col.projectCode"), t("col.osCode"), t("col.name"), t("col.customer"), t("col.service"), t("col.owner"),
    t("col.status"), t("col.result"), t("col.reason"),
  ]];
  for (const e of entries) {
    detail.push([
      e.rowNumber, e.projectCode, e.action === "CREATE" ? e.projectCode : "", e.name, customerText(e, t), serviceText(e, t), ownerText(e, t),
      t("status.default"), t(e.action === "CREATE" ? "result.created" : "action.ERROR"),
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

/** Mã dự án tạo tay kế tiếp khi bộ đếm = `counter` ("PRJ022"). Cùng cách viết với formatProjectCode. */
export const nextCodeText = (counter: number) => `PRJ${String(Math.trunc(counter) + 1).padStart(3, "0")}`;

/** Tên file báo cáo: "<mã lô>-du-an-doi-soat.xlsx". */
export const projectReportFileName = (code: string) => `${code.replace(/[^A-Za-z0-9-]/g, "")}-du-an-doi-soat.xlsx`;
