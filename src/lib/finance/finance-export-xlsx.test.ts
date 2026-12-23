import { test } from "node:test";
import assert from "node:assert/strict";
import { Workbook } from "exceljs";
import { exportWorkbook } from "./finance-export-xlsx";

// OGS-203: file .xlsx đọc lại được — đúng sheet, dòng tiêu đề, ô ngày / tiền; bộ lọc không có dữ liệu → chỉ dòng tiêu đề.

async function readBack(bytes: Uint8Array) {
  const book = new Workbook();
  await book.xlsx.load(Buffer.from(bytes) as unknown as ArrayBuffer);
  return book;
}

test("Sheet có dữ liệu: tiêu đề in đậm, ngày thành ô ngày, tiền định dạng #,##0, chữ công thức được chặn", async () => {
  const book = await readBack(
    await exportWorkbook([
      {
        name: "Thu",
        columns: [{ header: "Mã" }, { header: "Ngày", kind: "date" }, { header: "Gồm VAT", kind: "money" }, { header: "Ghi chú" }],
        rows: [["INV-2026-001", "2026-12-05", 1_100_000, "=1+1"]],
      },
      { name: "Chi", columns: [{ header: "Mã" }, { header: "Tiền PIT", kind: "money" }], rows: [] },
    ]),
  );
  assert.deepEqual(
    book.worksheets.map((s) => s.name),
    ["Thu", "Chi"],
  );
  const thu = book.getWorksheet("Thu")!;
  assert.equal(thu.getCell("A1").value, "Mã");
  assert.equal(thu.getRow(1).font?.bold, true);
  assert.equal(thu.getCell("A2").value, "INV-2026-001");
  const date = thu.getCell("B2").value;
  assert.ok(date instanceof Date && date.toISOString().startsWith("2026-12-05"));
  assert.equal(thu.getCell("C2").value, 1_100_000);
  assert.equal(thu.getCell("C2").numFmt, "#,##0");
  assert.equal(thu.getCell("D2").value, "'=1+1");
  // Không có dữ liệu → chỉ dòng tiêu đề.
  const chi = book.getWorksheet("Chi")!;
  assert.equal(chi.rowCount, 1);
  assert.equal(chi.getCell("B1").value, "Tiền PIT");
});
