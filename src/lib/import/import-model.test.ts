// node:test — chạy: node --import tsx --test src/lib/import/import-model.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  formatBatchCode,
  importRefusal,
  lookupValue,
  matchColumns,
  moneyByMonth,
  monthOf,
  nextBatchSeq,
  parseArgs,
  parseSources,
  sheetRows,
  UNKNOWN_MONTH,
  valueKey,
} from "@/lib/import/import-model";
import { HR_DEPARTMENT_VALUES, SALES_DEAL_SHEET } from "@/lib/import/mapping";

const FAKE = { DATABASE_URL: "postgresql://u:p@localhost:5432/ogs_fake_import" };

test("chặn chạy: thiếu cờ --confirm-fake-db / NODE_ENV=production / DB production", () => {
  assert.match(importRefusal(["--dir", "x"], FAKE) ?? "", /--confirm-fake-db/);
  assert.match(importRefusal(["--confirm-fake-db"], { ...FAKE, NODE_ENV: "production" }) ?? "", /production/);
  assert.match(importRefusal(["--confirm-fake-db"], { ...FAKE, NODE_ENV: " Production " }) ?? "", /production/);
  assert.match(importRefusal(["--confirm-fake-db"], { DATABASE_URL: "postgresql://u:p@db:5432/ogs_os" }) ?? "", /production/);
  assert.match(importRefusal(["--confirm-fake-db"], {}) ?? "", /DATABASE_URL trống/);
  assert.equal(importRefusal(["--confirm-fake-db"], { ...FAKE, NODE_ENV: "development" }), null);
  // Cờ phải đúng nguyên văn.
  assert.notEqual(importRefusal(["--confirm-fake"], FAKE), null);
});

test("đọc tham số lệnh + nguồn", () => {
  assert.deepEqual(parseArgs(["--dir", "data/x", "--sources=sales,hr", "--confirm-fake-db", "--by", "An"]), {
    dir: "data/x", sources: "sales,hr", "confirm-fake-db": "true", by: "An",
  });
  assert.deepEqual(parseSources("hr, sales"), { sources: ["SALES", "HR"], error: null });
  assert.match(parseSources("sales,fin").error ?? "", /FIN/);
  assert.match(parseSources(undefined).error ?? "", /thiếu --sources/);
});

test("mã lô IMP-YYYYMMDD-NNN theo ngày VN, số tiếp theo trong ngày", () => {
  const at = new Date("2026-12-09T18:30:00Z"); // 01:30 ngày 10/12 giờ VN
  assert.equal(formatBatchCode(at, 1), "IMP-20261210-001");
  assert.equal(nextBatchSeq(["IMP-20261210-001", "IMP-20261210-007", "IMP-20261209-020"], at), 8);
  assert.equal(nextBatchSeq([], at), 1);
});

test("đổi giá trị cũ: bỏ dấu, không phân biệt hoa thường, khoảng trắng quanh /", () => {
  assert.equal(valueKey("  Pending /Cancel "), "pending/cancel");
  assert.equal(lookupValue(HR_DEPARTMENT_VALUES, "ke toan"), "FIN");
  assert.equal(lookupValue(HR_DEPARTMENT_VALUES, "BAN ĐIỀU HÀNH"), "BOD");
  assert.equal(lookupValue(HR_DEPARTMENT_VALUES, "Marketing"), undefined);
  assert.equal(lookupValue(HR_DEPARTMENT_VALUES, ""), undefined);
});

test("ghép cột theo tên (thứ tự bất kỳ, tên khác, cột lạ) + báo cột bắt buộc thiếu", () => {
  const header = ["Ghi chú", "TRẠNG THÁI", "Giá trị", "ma deal", "Tên deal", "Mã khách hàng", "Ngày nhận lead", "Cột lạ"];
  const cols = matchColumns(SALES_DEAL_SHEET, header);
  assert.deepEqual(cols.missing, []);
  assert.equal(cols.colOf.get("status"), 1);
  assert.equal(cols.colOf.get("value"), 2);
  assert.equal(cols.colOf.get("customerCode"), 5);
  assert.equal(cols.colOf.has("owner"), false);
  assert.deepEqual(matchColumns(SALES_DEAL_SHEET, ["Mã deal", "Tên deal"]).missing, ["Mã KH", "Giá trị (VND)", "Ngày nhận lead", "Trạng thái"]);
  const rows = sheetRows([header, ["", " Pitching ", "1", "DEAL001", "A   B", "CUS001", "2026-01-01", "x"], ["", "", "", "", "", "", "", ""], ["n"]], cols);
  assert.deepEqual(rows.map((r) => r.rowNumber), [2, 4]);
  assert.equal(rows[0].get("status"), "Pitching");
  assert.equal(rows[0].get("title"), "A B");
  assert.equal(rows[0].get("owner"), "");
  assert.equal(rows[1].get("note"), "n");
});

test("tổng tiền theo tháng: chênh lệch = Sheet − đã nhập − đã có − bị loại − chờ duyệt", () => {
  assert.equal(monthOf("2026-03-15"), "2026-03");
  assert.equal(monthOf(null), UNKNOWN_MONTH);
  const m = moneyByMonth(
    [
      { month: "2026-02", value: 10, outcome: "IMPORT" },
      { month: "2026-02", value: 5, outcome: "REJECTED" },
      { month: UNKNOWN_MONTH, value: 7, outcome: "REJECTED" },
      { month: "2026-01", value: 3, outcome: "ALREADY" },
      { month: "2026-01", value: 2, outcome: "PENDING" },
    ],
    [{ month: "2026-02", value: 9 }],
  );
  assert.deepEqual(m.map((x) => [x.month, x.sheet, x.imported, x.already, x.rejected, x.pending, x.diff]), [
    ["2026-01", 5, 0, 3, 0, 2, 0],
    ["2026-02", 15, 9, 0, 5, 0, 1], // OS đọc lại 9 ≠ 10 trên file → lệch 1
    [UNKNOWN_MONTH, 7, 0, 0, 7, 0, 0],
  ]);
});
