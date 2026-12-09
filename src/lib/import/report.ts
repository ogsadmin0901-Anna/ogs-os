// Báo cáo đối soát Excel <mã lô>.xlsx của công cụ import (OGS-70, spec mục 7) — mỗi mục 1 sheet.
// reportSheets THUẦN (test: report.test.ts); buildReportXlsx ghi ra file xlsx (SheetJS).

import * as XLSX from "xlsx";
import { IMPORT_SOURCES } from "@/lib/import/mapping";
import { ENTITY_LABEL } from "@/lib/import/store";
import { BATCH_STATUS_LABEL, type BatchSummary, type EntityType, type IssueKind, type ReportRow } from "@/lib/import/types";

export const REPORT_SHEETS = {
  overview: "Tổng quan",
  money: "Tổng tiền theo tháng",
  duplicate: "Mã - tên trùng",
  nonstandard: "Mã lệch chuẩn",
  missing: "Quan hệ thiếu",
  rejected: "Dòng không nhập",
  pending: "Chờ OGS duyệt",
} as const;

type Cell = string | number;
type Sheet = Cell[][];

/** "2026-12-09T03:05:00Z" → "09/12/2026 10:05" (giờ VN). */
export function vnDateTime(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(new Date(iso).getTime() + 7 * 3_600_000).toISOString();
  return `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)} ${d.slice(11, 16)}`;
}

const ROW_HEADER = ["Nguồn", "Sheet", "Dòng", "Mã", "Tên", "Lý do"];

function issueSheet(rows: readonly ReportRow[], kind: IssueKind): Sheet {
  const out: Sheet = [ROW_HEADER];
  for (const r of rows) {
    for (const i of r.issues) if (i.kind === kind) out.push([r.source, r.sheet, r.rowNumber, r.code ?? "", r.name ?? "", i.reason]);
  }
  return out;
}

/** Nội dung từng sheet báo cáo (tên sheet → bảng ô). */
export function reportSheets(summary: BatchSummary): Map<string, Sheet> {
  const rows = summary.sources.flatMap((s) => s.rows);
  const overview: Sheet = [
    ["Mã lô", summary.code],
    ["Trạng thái", BATCH_STATUS_LABEL[summary.status]],
    ["Bắt đầu", vnDateTime(summary.startedAt)],
    ["Kết thúc", vnDateTime(summary.finishedAt)],
    ["Người chạy", summary.createdBy],
    ["Nguồn", summary.sources.map((s) => IMPORT_SOURCES[s.source].label).join(", ")],
    ["Lỗi", summary.error ?? ""],
    [],
    ["Nguồn", "Sheet", "Số dòng đọc", "Đã nhập", "Đã có từ lô trước (bỏ qua)", "Bị loại", "Chờ OGS duyệt", "Đối soát số dòng"],
  ];
  for (const src of summary.sources) {
    if (src.status === "FAILED") { overview.push([src.source, "(cả nguồn)", "", 0, "", "", "", `Lỗi — đã huỷ phần đã ghi: ${src.error ?? ""}`]); continue; }
    for (const s of src.sheets) {
      const ok = s.read === s.imported + s.already + s.rejected + s.pending;
      overview.push([s.source, s.sheet, s.read, s.imported, s.already, s.rejected, s.pending, ok ? "Khớp" : "Lệch"]);
    }
  }
  overview.push([], ["Bản ghi OS đã tạo", "Số lượng"]);
  for (const src of summary.sources) {
    for (const [type, n] of Object.entries(src.created) as [EntityType, number][]) overview.push([`${src.source} · ${ENTITY_LABEL[type]}`, n]);
  }

  const money: Sheet = [["Tháng", "Tổng trên Sheet", "Đã nhập (đọc lại từ OS)", "Đã có từ lô trước", "Bị loại", "Chờ OGS duyệt", "Chênh lệch"]];
  for (const src of summary.sources) {
    for (const m of src.money) money.push([m.month, m.sheet, m.imported, m.already, m.rejected, m.pending, m.diff]);
  }
  if (money.length === 1) money.push(["(không có dữ liệu tiền — chỉ áp cho SALES)"]);

  const rejected: Sheet = [[...ROW_HEADER.slice(0, 5), "Kết quả", "Lý do"]];
  for (const r of rows) {
    rejected.push([r.source, r.sheet, r.rowNumber, r.code ?? "", r.name ?? "", r.outcome === "PENDING" ? "Chờ OGS duyệt" : "Bị loại", r.issues.map((i) => i.reason).join("; ")]);
  }

  return new Map<string, Sheet>([
    [REPORT_SHEETS.overview, overview],
    [REPORT_SHEETS.money, money],
    [REPORT_SHEETS.duplicate, issueSheet(rows, "DUPLICATE")],
    [REPORT_SHEETS.nonstandard, issueSheet(rows, "NONSTANDARD")],
    [REPORT_SHEETS.missing, issueSheet(rows, "MISSING_RELATION")],
    [REPORT_SHEETS.rejected, rejected],
    [REPORT_SHEETS.pending, issueSheet(rows, "PENDING_REVIEW")],
  ]);
}

/** File xlsx báo cáo. Cột rộng theo nội dung (tối đa 80 ký tự). */
export function buildReportXlsx(summary: BatchSummary): Buffer {
  const book = XLSX.utils.book_new();
  for (const [name, sheet] of reportSheets(summary)) {
    const ws = XLSX.utils.aoa_to_sheet(sheet);
    const widths: number[] = [];
    for (const row of sheet) row.forEach((c, i) => { widths[i] = Math.min(80, Math.max(widths[i] ?? 8, String(c).length + 2)); });
    ws["!cols"] = widths.map((wch) => ({ wch }));
    XLSX.utils.book_append_sheet(book, ws, name);
  }
  return XLSX.write(book, { type: "buffer", bookType: "xlsx" }) as Buffer;
}
