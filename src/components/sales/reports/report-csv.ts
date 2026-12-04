// Xuất CSV các bảng đang hiện của Dashboard (chạy ở trình duyệt): UTF-8 có BOM để Excel đọc đúng tiếng Việt.
// Số tiền / số lượng để dạng số thô (không phân cách nghìn) → Excel hiểu là số. Ô chữ bắt đầu bằng = + - @ được thêm "'"
// (chặn chèn công thức qua tên khách / nguồn lead).

type Cell = string | number | null;
type Row = Cell[];

const FORMULA_START = /^[=+\-@\t\r]/;
/** Giữ URL blob đủ lâu cho trình duyệt bắt đầu tải (Safari huỷ tải nếu thu hồi ngay). */
const REVOKE_DELAY_MS = 1000;

function cellText(cell: Cell): string {
  if (cell == null) return "";
  if (typeof cell === "number") return Number.isFinite(cell) ? String(cell) : "";
  return FORMULA_START.test(cell) ? `'${cell}` : cell;
}

export function toCsv(rows: readonly Row[]): string {
  return rows.map((row) => row.map((c) => `"${cellText(c).replace(/"/g, '""')}"`).join(",")).join("\r\n");
}

/** Tải file CSV (thêm BOM UTF-8 cho Excel). */
export function downloadCsv(filename: string, csv: string): void {
  const blob = new Blob(["﻿", csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS);
}
