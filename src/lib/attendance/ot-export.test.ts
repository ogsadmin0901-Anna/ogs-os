import { test } from "node:test";
import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import { buildOtExportXlsx, OT_EXPORT_INFO_SHEET } from "@/lib/attendance/ot-export";
import { OT_EXPORT_COLUMNS, OT_EXPORT_SHEET, exportFileName, type OtReportRow } from "@/lib/attendance/ot-model";

// OGS-233: file Excel của route GET /api/v1/attendance/ot/report/export (Xuất Excel theo file HR Master).

async function readBack(file: Uint8Array) {
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(file.buffer as ArrayBuffer);
  const sheet = book.getWorksheet(OT_EXPORT_SHEET);
  assert.ok(sheet, "phải có sheet Timesheet Import");
  return sheet;
}

const row = (over: Partial<OtReportRow> = {}): OtReportRow => ({
  emp_key: "e1",
  emp_id: "EMP001",
  name: "Nguyễn Văn A",
  department: null,
  std_days: null,
  worked_days: null,
  paid_leave: null,
  unpaid_leave: null,
  meal_days: null,
  blank_days: null,
  ot_weekday_h: 2.5,
  ot_weekend_h: 4,
  ot_holiday_h: 0,
  ot_total_h: 6.5,
  pending_count: 1,
  late_count: null,
  early_count: null,
  missing_out_count: null,
  unmarked_count: null,
  anomaly_count: null,
  ...over,
});

test("kỳ chưa có dữ liệu → file chỉ có dòng tiêu đề 12 cột HR Master, in đậm (AC2)", async () => {
  const sheet = await readBack(await buildOtExportXlsx({ period: "2026-12", rows: [] }));
  assert.equal(sheet.rowCount, 1);
  const header = sheet.getRow(1);
  assert.deepEqual(
    Array.from({ length: OT_EXPORT_COLUMNS.length }, (_, i) => header.getCell(i + 1).value),
    [...OT_EXPORT_COLUMNS],
  );
  assert.equal(header.getCell(13).value, null, "không có cột thứ 13");
  assert.equal(header.font?.bold, true);
});

test("mỗi nhân viên 1 dòng, đúng thứ tự cột; cột chấm công + Emp_ID trống để trống (AC1)", async () => {
  const sheet = await readBack(
    await buildOtExportXlsx({ period: "2026-12", rows: [row(), row({ emp_key: "e2", emp_id: null, name: "Trần B", ot_weekday_h: 0, ot_weekend_h: 0, ot_holiday_h: 3 })] }),
  );
  assert.equal(sheet.rowCount, 3);
  const values = (n: number) => Array.from({ length: 12 }, (_, i) => sheet.getRow(n).getCell(i + 1).value);
  assert.deepEqual(values(2), ["2026-12", "EMP001", "Nguyễn Văn A", null, null, null, null, null, 2.5, 4, 0, null]);
  assert.deepEqual(values(3), ["2026-12", null, "Trần B", null, null, null, null, null, 0, 0, 3, null]);
});

test("OGS-423 AC7: file ghi rõ kỳ dữ liệu (từ ngày – đến ngày) trong sheet Kỳ dữ liệu, tiêu đề file và tên file", async () => {
  const file = await buildOtExportXlsx(
    { period: "2027-02", rows: [row()], locked: true },
    { departmentLabel: "Kinh doanh", exportedAt: new Date("2027-03-01T03:05:00Z") },
  );
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(file.buffer as ArrayBuffer);
  // Sheet Timesheet Import vẫn đúng 12 cột (HR Master nhập thẳng).
  const main = book.getWorksheet(OT_EXPORT_SHEET);
  assert.ok(main);
  assert.equal(main.getRow(1).getCell(13).value, null);
  const info = book.getWorksheet(OT_EXPORT_INFO_SHEET);
  assert.ok(info, "phải có sheet Kỳ dữ liệu");
  const pairs = Array.from({ length: info.rowCount }, (_, i) => [info.getRow(i + 1).getCell(1).value, info.getRow(i + 1).getCell(2).value]);
  assert.deepEqual(pairs.slice(0, 3), [
    ["Kỳ / Period", "2027-02"],
    ["Từ ngày / From", "01/02/2027"],
    ["Đến ngày / To", "28/02/2027"],
  ]);
  assert.ok(pairs.some(([, v]) => v === "Kinh doanh"));
  assert.ok(pairs.some(([, v]) => v === "01/03/2027 10:05"), "giờ xuất theo giờ VN");
  assert.equal(book.subject, "2027-02-01 – 2027-02-28");
  assert.equal(exportFileName("2027-02"), "Timesheet-Import-2027-02-01_den_2027-02-28.xlsx");
  assert.equal(exportFileName("2028-02"), "Timesheet-Import-2028-02-01_den_2028-02-29.xlsx");
});
