import { OT_EXPORT_COLUMNS, OT_EXPORT_SHEET, exportRowOf, type OtReportData } from "@/lib/attendance/ot-model";

// File Excel báo cáo Chấm công & OT (OGS-195, sửa OGS-233): 1 sheet "Timesheet Import", đúng 12 cột tab 05 Timesheet Import của HR
// Master, dòng tiêu đề in đậm. Kỳ chưa có dữ liệu → file chỉ có dòng tiêu đề. Tách khỏi route để test được (ot-export.test.ts).
// exceljs để ngoài bundle (serverExternalPackages); bản standalone cần thêm file của vài gói phụ — xem outputFileTracingIncludes ở
// next.config.ts (thiếu là route xuất lỗi 500 "Chưa xử lý được"). Nạp exceljs lúc gọi (import động) để lỗi nạp thư viện cũng vào
// try/catch của route → log rõ nguyên nhân, không chỉ là trang lỗi chung của Next.

const COL_WIDTHS = [10, 12, 28, 14, 16, 14, 18, 16, 14, 12, 10, 18];

export async function buildOtExportXlsx(report: Pick<OtReportData, "period" | "rows">): Promise<Uint8Array<ArrayBuffer>> {
  const ExcelJS = await import("exceljs");
  // Gói CommonJS: tuỳ nơi chạy (bundle Next / Node thuần) tên Workbook nằm thẳng trên module hoặc trong default.
  const Workbook = ExcelJS.Workbook ?? (ExcelJS as unknown as { default: typeof ExcelJS }).default.Workbook;
  const book = new Workbook();
  const sheet = book.addWorksheet(OT_EXPORT_SHEET);
  sheet.columns = OT_EXPORT_COLUMNS.map((header, i) => ({ header, key: `c${i}`, width: COL_WIDTHS[i] }));
  sheet.getRow(1).font = { bold: true };
  for (const row of report.rows) sheet.addRow(exportRowOf(report.period, row));
  const buf = await book.xlsx.writeBuffer();
  return new Uint8Array(buf as ArrayBuffer);
}
