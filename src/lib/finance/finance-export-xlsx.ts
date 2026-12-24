import { Workbook } from "exceljs";
import { safeSheetNames, safeText, type ExportCellKind, type ExportSheet } from "@/lib/finance/finance-export-model";

// Ghi các sheet xuất của /finance (OGS-203) thành file .xlsx bằng exceljs (như pnl-export / OT export). Không đụng DB — test:
// finance-export-xlsx.test.ts. Dòng 1 = tiêu đề (in đậm, cố định khi cuộn); không có dữ liệu → file chỉ có dòng tiêu đề.

const NUM_FMT: Partial<Record<ExportCellKind, string>> = {
  money: "#,##0",
  percent: "0.0",
  number: "0",
  date: "dd/mm/yyyy",
  vnd: '#,##0" ₫"',
  ratio: "0.0%",
};
const DEFAULT_WIDTH: Record<ExportCellKind, number> = { text: 20, money: 16, date: 12, number: 10, percent: 8, vnd: 18, ratio: 8 };
const YMD = /^\d{4}-\d{2}-\d{2}$/;

export async function exportWorkbook(sheets: readonly ExportSheet[]): Promise<Uint8Array<ArrayBuffer>> {
  const book = new Workbook();
  const names = safeSheetNames(sheets.map((s) => s.name));
  sheets.forEach((s, i) => {
    const sheet = book.addWorksheet(names[i], { views: [{ state: "frozen", ySplit: 1 }] });
    sheet.columns = s.columns.map((c, j) => {
      const kind = c.kind ?? "text";
      const fmt = NUM_FMT[kind];
      return { header: c.header, key: `c${j}`, width: c.width ?? DEFAULT_WIDTH[kind], ...(fmt ? { style: { numFmt: fmt } } : {}) };
    });
    sheet.getRow(1).font = { bold: true };
    for (const row of s.rows) {
      sheet.addRow(
        row.map((v, j) => {
          if (v === null || v === "") return null;
          const kind = s.columns[j]?.kind ?? "text";
          // Ngày "YYYY-MM-DD" → ô ngày thật (UTC 0h — đúng ngày lịch đã lưu).
          if (kind === "date" && typeof v === "string" && YMD.test(v)) return new Date(`${v}T00:00:00.000Z`);
          return typeof v === "string" ? safeText(v) : v;
        }),
      );
    }
  });
  const buf = await book.xlsx.writeBuffer();
  return new Uint8Array(buf as ArrayBuffer);
}
