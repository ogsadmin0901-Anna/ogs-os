import { test } from "node:test";
import assert from "node:assert/strict";
import { csvErrorMessage, parseAdsCsv, parseCsvDate, parseCsvInt, splitCsvLine } from "./ads-csv";

const ymd = (d: Date) => d.toISOString().slice(0, 10);

test("CSV hợp lệ: phân cách phẩy, cột tuỳ thứ tự, ô trống revenue / orders = 0, orders_net trống = null", () => {
  const r = parseAdsCsv("Date,Spend,Revenue,Orders,Orders_Net\n2026-12-01,5000000,20000000,10,9\n02/12/2026,7000000,,,\n");
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.equal(r.rows.length, 2);
  assert.deepEqual(
    r.rows.map((x) => [ymd(x.date), x.spendVnd, x.attributedRevenueVnd, x.ordersSuccess, x.ordersNetAfterReturn]),
    [
      ["2026-12-01", 5_000_000, 20_000_000, 10, 9],
      ["2026-12-02", 7_000_000, 0, 0, null],
    ],
  );
});

test("CSV chấm phẩy (Excel VN), BOM, ngoặc kép, số có phân cách nghìn", () => {
  const r = parseAdsCsv('﻿orders;date;spend;revenue;orders_net\r\n3;2026-12-05;"12.000.000";"1,500,000";2\r\n');
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.equal(r.rows[0].spendVnd, 12_000_000);
  assert.equal(r.rows[0].attributedRevenueVnd, 1_500_000);
  assert.equal(r.rows[0].ordersSuccess, 3);
});

test("AC3: có dòng sai → báo đúng số dòng, không trả dòng nào", () => {
  const csv = [
    "date,spend,revenue,orders,orders_net",
    "2026-12-01,1000,0,1,1", // dòng 2 đúng
    "2026-13-01,1000,0,1,1", // dòng 3: ngày sai
    "",
    "2026-12-03,-5,0,1,1", // dòng 5: spend âm
    "2026-12-04,1.5,0,1,1", // dòng 6: số lẻ
    "2026-12-01,1000,0,1,1", // dòng 7: trùng ngày dòng 2
    "2026-12-08,1000,0,1,3", // dòng 8: orders_net > orders
    "2026-12-09,1000", // dòng 9: thiếu cột
  ].join("\n");
  const r = parseAdsCsv(csv);
  assert.equal(r.ok, false);
  if (r.ok) return;
  assert.deepEqual(
    r.errors.map((e) => e.line),
    [3, 5, 6, 7, 8, 9],
  );
  assert.match(r.errors[3].message, /lặp \(đã có ở dòng 2\)/);
  const msg = csvErrorMessage(r.errors);
  assert.match(msg, /6 dòng lỗi — chưa nhập dòng nào/);
  assert.match(msg, /Dòng 3:/);
});

test("CSV thiếu cột / trống / chỉ có tiêu đề", () => {
  const missing = parseAdsCsv("date,spend,revenue\n2026-12-01,1,1");
  assert.equal(missing.ok, false);
  if (!missing.ok) assert.match(missing.errors[0].message, /Thiếu cột: orders, orders_net/);
  const empty = parseAdsCsv("  \n");
  assert.equal(empty.ok, false);
  const onlyHeader = parseAdsCsv("date,spend,revenue,orders,orders_net\n");
  assert.equal(onlyHeader.ok, false);
  if (!onlyHeader.ok) assert.match(onlyHeader.errors[0].message, /không có dòng/);
});

test("đọc số / ngày / tách dòng", () => {
  assert.equal(parseCsvInt("12000000"), 12_000_000);
  assert.equal(parseCsvInt("12.000.000"), 12_000_000);
  assert.equal(parseCsvInt("12 000 000"), 12_000_000);
  assert.equal(parseCsvInt("12.000,000"), null);
  assert.equal(parseCsvInt("1.5"), null);
  assert.equal(parseCsvInt("-1"), null);
  assert.equal(parseCsvInt("abc"), null);
  assert.equal(ymd(parseCsvDate("5/1/2027")!), "2027-01-05");
  assert.equal(parseCsvDate("31/02/2027"), null);
  assert.deepEqual(splitCsvLine('a,"b,""c""",d', ","), ["a", 'b,"c"', "d"]);
});
