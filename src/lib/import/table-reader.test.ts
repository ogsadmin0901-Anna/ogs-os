// node:test — chạy: node --import tsx --test src/lib/import/table-reader.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import * as XLSX from "xlsx";
import { IMPORT_SOURCES } from "@/lib/import/mapping";
import { findSheet, parseCsv, readSourceFiles, readXlsx, writeXlsx } from "@/lib/import/table-reader";
import { FIXTURE_DIR } from "@/lib/import/test-fixtures";

test("CSV: ngoặc kép, dấu phẩy / xuống dòng trong ô, BOM, CRLF", () => {
  assert.deepEqual(parseCsv('﻿a,b\r\n"x, y","dòng 1\ndòng 2"\r\n"có ""ngoặc""",\n'), [
    ["a", "b"],
    ["x, y", "dòng 1\ndòng 2"],
    ['có "ngoặc"', ""],
  ]);
  assert.deepEqual(parseCsv("a,b"), [["a", "b"]]);
});

test("xlsx: ô ngày → YYYY-MM-DD, ô số → số nguyên văn", () => {
  const ws = XLSX.utils.aoa_to_sheet([["Ngày", "Tiền", "Chữ"], [new Date(Date.UTC(2026, 0, 15)), 30000000, "CUS001"]], { cellDates: false });
  ws["A2"].z = "dd/mm/yyyy";
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, ws, "Deal");
  const sheets = readXlsx(XLSX.write(book, { type: "buffer", bookType: "xlsx" }) as Buffer);
  assert.deepEqual(sheets.get("Deal"), [["Ngày", "Tiền", "Chữ"], ["2026-01-15", "30000000", "CUS001"]]);
});

test("đọc thư mục: CSV kiểu Google Sheets '<file> - <sheet>.csv'", () => {
  const sales = readSourceFiles(FIXTURE_DIR, IMPORT_SOURCES.SALES);
  assert.deepEqual([...sales.sheets.keys()].sort(), ["Deal", "Khách hàng"]);
  assert.equal(findSheet(sales.sheets, "khach hang")?.[0][0], "Mã KH");
  const hr = readSourceFiles(FIXTURE_DIR, IMPORT_SOURCES.HR);
  assert.deepEqual(hr.files, ["HR - Nhân sự.csv"]);
});

test("đọc thư mục: ưu tiên <file>.xlsx (nhiều tab)", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "ogs70-"));
  try {
    const csv = readSourceFiles(FIXTURE_DIR, IMPORT_SOURCES.SALES).sheets;
    writeFileSync(path.join(dir, "sales.xlsx"), writeXlsx(csv));
    writeFileSync(path.join(dir, "SALES - Deal.csv"), "bị bỏ qua vì đã có xlsx");
    const r = readSourceFiles(dir, IMPORT_SOURCES.SALES);
    assert.deepEqual(r.files, ["sales.xlsx"]);
    assert.deepEqual(r.sheets.get("Deal"), csv.get("Deal"));
    assert.equal(readSourceFiles(dir, IMPORT_SOURCES.HR).sheets.size, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
