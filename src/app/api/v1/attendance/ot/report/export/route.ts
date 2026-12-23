import { Workbook } from "exceljs";
import { otRoute, OT_NO_STORE } from "@/lib/attendance/ot-api";
import { otReportForExport } from "@/lib/attendance/ot-server";
import { OT_EXPORT_COLUMNS, OT_EXPORT_SHEET, exportFileName, exportRowOf } from "@/lib/attendance/ot-model";

// GET /api/v1/attendance/ot/report/export?period=YYYY-MM&department=<id|all> (OGS-195) — xuất Excel đúng bộ lọc của báo cáo, chỉ People
// và CEO (vai khác → 403). 1 sheet "Timesheet Import", đúng 12 cột tab 05 Timesheet Import của HR Master (OT_EXPORT_COLUMNS). Cột chấm
// công + Ngày còn trống để trống; Emp_ID trống khi hồ sơ chưa có mã. Không có cột tiền.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const COL_WIDTHS = [10, 12, 28, 14, 16, 14, 18, 16, 14, 12, 10, 18];

export const GET = otRoute(async ({ actor, request, now }) => {
  const q = request.nextUrl.searchParams;
  const report = await otReportForExport(actor, q.get("period"), q.get("department"), now);
  const book = new Workbook();
  const sheet = book.addWorksheet(OT_EXPORT_SHEET);
  sheet.columns = OT_EXPORT_COLUMNS.map((header, i) => ({ header, key: `c${i}`, width: COL_WIDTHS[i] }));
  sheet.getRow(1).font = { bold: true };
  for (const row of report.rows) sheet.addRow(exportRowOf(report.period, row));
  const buf = await book.xlsx.writeBuffer();
  return new Response(new Uint8Array(buf as ArrayBuffer), {
    headers: {
      ...OT_NO_STORE,
      "content-disposition": `attachment; filename="${exportFileName(report.period)}"`,
      "x-content-type-options": "nosniff",
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    },
  });
});
