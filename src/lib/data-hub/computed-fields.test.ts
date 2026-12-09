import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { COMPUTED_FIELDS } from "./computed-fields";

// AC5 (OGS-83): danh sách 10 trường tự tính trỏ ĐÚNG nơi tính — file có thật và có `export function <hàm>`.

const EXPECTED = [
  "Deal Status",
  "PMAX nhận",
  "% PMAX Share",
  "OGS Profit",
  "% COGS",
  "Contract Value gồm VAT",
  "Số tháng",
  "Outstanding",
  "Days Overdue",
  "Payment Status",
];

test("đủ 10 trường theo spec 07.4, key không trùng", () => {
  assert.deepEqual(COMPUTED_FIELDS.map((f) => f.name), EXPECTED);
  assert.equal(new Set(COMPUTED_FIELDS.map((f) => f.key)).size, 10);
});

test("trường đã có nơi tính: file tồn tại và export đúng hàm", () => {
  for (const f of COMPUTED_FIELDS) {
    if (!f.file) continue;
    const full = path.join(process.cwd(), f.file);
    assert.ok(existsSync(full), `${f.name}: không thấy ${f.file}`);
    assert.ok(f.fn, `${f.name}: thiếu tên hàm`);
    const src = readFileSync(full, "utf8");
    assert.match(src, new RegExp(`export function ${f.fn}\\(`), `${f.name}: ${f.file} không có export function ${f.fn}`);
    assert.ok(f.formula, `${f.name}: thiếu diễn giải công thức`);
  }
});

test("PMAX nhận / % PMAX Share: chưa xác định nơi tính — không tự viết công thức", () => {
  for (const key of ["pmax-received", "pmax-share"]) {
    const f = COMPUTED_FIELDS.find((x) => x.key === key)!;
    assert.equal(f.file, null);
    assert.equal(f.fn, null);
    assert.equal(f.formula, null);
    assert.match(f.note, /Chưa xác định nơi tính/);
  }
});
