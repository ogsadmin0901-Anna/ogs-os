import { OT_EXPORT_COLUMNS, OT_EXPORT_SHEET, exportRowOf, type OtReportData } from "@/lib/attendance/ot-model";
import { periodRangeOf, vnDateLabel } from "@/lib/attendance/attendance-team-model";
import { vnParts } from "@/lib/vn-time";

// File Excel báo cáo Chấm công & OT (OGS-195, sửa OGS-233): 1 sheet "Timesheet Import", đúng 12 cột tab 05 Timesheet Import của HR
// Master, dòng tiêu đề in đậm. Kỳ chưa có dữ liệu → file chỉ có dòng tiêu đề. Tách khỏi route để test được (ot-export.test.ts).
// exceljs để ngoài bundle (serverExternalPackages); bản standalone cần thêm file của vài gói phụ — xem outputFileTracingIncludes ở
// next.config.ts (thiếu là route xuất lỗi 500 "Chưa xử lý được"). Nạp exceljs lúc gọi (import động) để lỗi nạp thư viện cũng vào
// try/catch của route → log rõ nguyên nhân, không chỉ là trang lỗi chung của Next.
// OGS-423 (AC7): ghi rõ kỳ dữ liệu — sheet thứ 2 "Kỳ dữ liệu" (từ ngày – đến ngày, trạng thái kỳ, bộ phận, lúc xuất) + tiêu đề / chủ đề của
// file; sheet "Timesheet Import" giữ nguyên đúng 12 cột để HR Master nhập thẳng. Tên file cũng có từ ngày – đến ngày (exportFileName).

export const OT_EXPORT_INFO_SHEET = "Kỳ dữ liệu";

export interface OtExportInfo {
  /** Tên bộ phận đang lọc ("Tất cả bộ phận" khi không lọc). */
  departmentLabel: string;
  exportedAt: Date;
}

// i18n-ignore — chữ trong file Excel xuất cho FIN (tiếng Việt / tiếng Anh như tiêu đề cột HR Master)
const INFO_LABEL = {
  period: "Kỳ / Period",
  from: "Từ ngày / From",
  to: "Đến ngày / To",
  state: "Trạng thái kỳ / Period status",
  locked: "Đã khoá — số liệu theo bản chốt",
  open: "Đang mở — số liệu tính tới lúc xuất",
  department: "Bộ phận / Department",
  exportedAt: "Xuất lúc / Exported at",
  rows: "Số nhân viên / Employees",
  title: (from: string, to: string) => `Timesheet Import — kỳ ${from} đến ${to}`,
} as const;

const two = (n: number) => String(n).padStart(2, "0");
const vnStamp = (d: Date) => {
  const p = vnParts(d);
  return `${two(p.day)}/${two(p.month)}/${p.year} ${two(p.hour)}:${two(p.minute)}`;
};

const COL_WIDTHS = [10, 12, 28, 14, 16, 14, 18, 16, 14, 12, 10, 18];

export async function buildOtExportXlsx(
  report: Pick<OtReportData, "period" | "rows"> & { locked?: boolean },
  info: OtExportInfo = { departmentLabel: "", exportedAt: new Date() },
): Promise<Uint8Array<ArrayBuffer>> {
  const ExcelJS = await import("exceljs");
  // Gói CommonJS: tuỳ nơi chạy (bundle Next / Node thuần) tên Workbook nằm thẳng trên module hoặc trong default.
  const Workbook = ExcelJS.Workbook ?? (ExcelJS as unknown as { default: typeof ExcelJS }).default.Workbook;
  const book = new Workbook();
  const sheet = book.addWorksheet(OT_EXPORT_SHEET);
  sheet.columns = OT_EXPORT_COLUMNS.map((header, i) => ({ header, key: `c${i}`, width: COL_WIDTHS[i] }));
  sheet.getRow(1).font = { bold: true };
  for (const row of report.rows) sheet.addRow(exportRowOf(report.period, row));
  const range = periodRangeOf(report.period);
  const from = vnDateLabel(range.from);
  const to = vnDateLabel(range.to);
  book.title = INFO_LABEL.title(from, to);
  book.subject = `${range.from} – ${range.to}`;
  const meta = book.addWorksheet(OT_EXPORT_INFO_SHEET);
  meta.columns = [
    { key: "k", width: 30 },
    { key: "v", width: 44 },
  ];
  meta.addRows([
    [INFO_LABEL.period, report.period],
    [INFO_LABEL.from, from],
    [INFO_LABEL.to, to],
    [INFO_LABEL.state, report.locked ? INFO_LABEL.locked : INFO_LABEL.open],
    [INFO_LABEL.department, info.departmentLabel],
    [INFO_LABEL.rows, report.rows.length],
    [INFO_LABEL.exportedAt, vnStamp(info.exportedAt)],
  ]);
  meta.getColumn(1).font = { bold: true };
  const buf = await book.xlsx.writeBuffer();
  return new Uint8Array(buf as ArrayBuffer);
}
