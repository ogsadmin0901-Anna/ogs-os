import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// OGS-440: khung Tài chính — từ lg tách hàng ô lọc (trên) và hàng nút (dưới, căn phải); ô lọc bật keepLabel (tên ô không bị cắt,
// chỉ rút gọn giá trị + rê chuột xem đủ). CustomSelect mặc định giữ hành vi cũ cho các màn khác.

const root = process.cwd();
const read = (p: string) => readFileSync(join(root, p), "utf8");
const frame = read("src/components/finance/finance-frame.tsx");
const select = read("src/components/custom-select.tsx");

test("AC2: từ lg ô lọc và hàng nút là 2 hàng — không còn chung 1 hàng, nhóm ô lọc không bị co về 0", () => {
  assert.doesNotMatch(frame, /lg:flex-row/);
  assert.doesNotMatch(frame, /lg:flex-1/);
  const filterRow = frame.match(/data-fin-filter-row=""\s+className="([^"]+)"/)?.[1] ?? "";
  assert.match(filterRow, /lg:flex-wrap/);
  // Điện thoại giữ lưới 2 cột như cũ.
  assert.match(filterRow, /grid-cols-2/);
  const actionRow = frame.match(/data-fin-action-row="" className="([^"]+)"/)?.[1] ?? "";
  assert.match(actionRow, /flex-wrap/);
  assert.match(actionRow, /lg:justify-end/);
});

test("AC1: mọi ô chọn lọc của khung Tài chính bật keepLabel", () => {
  const filterSelects = frame.match(/<CustomSelect[\s\S]*?\/>/g) ?? [];
  assert.ok(filterSelects.length >= 8, `chỉ thấy ${filterSelects.length} ô`);
  for (const s of filterSelects) assert.match(s, /variant="filter"[\s\S]*keepLabel/, s.slice(0, 120));
});

test("AC5: CustomSelect mặc định không bật keepLabel — giữ giới hạn 200px và cắt chung cho màn ngoài Tài chính", () => {
  assert.match(select, /keepLabel = false/);
  assert.match(select, /"max-w-\[min\(200px,100%\)\]"/);
  assert.match(select, /keepLabel \? "" : "lg:max-w-\[min\(200px,100%\)\]"/);
});

test("AC1: khi bật keepLabel tên ô không co, chỉ giá trị rút gọn (tối đa 180px từ lg) và có chữ đủ khi rê chuột", () => {
  assert.match(select, /title=\{keepLabel \?/);
  assert.match(select, /className="max-w-full shrink-0 truncate"/);
  assert.match(select, /data-filter-value="" className="min-w-0 truncate pl-1 font-semibold lg:max-w-\[180px\]"/);
});
