// node:test — chạy: npx tsx --test src/lib/projects/format.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { formatCompact, formatCompactAmount } from "@/lib/projects/format";

test("formatCompact: tỷ / tr cho số lớn, giữ đủ số dưới 1 triệu, trống → —", () => {
  assert.equal(formatCompact(1_250_000_000), "1,3 tỷ");
  assert.equal(formatCompact(164_000_000), "164 tr");
  assert.equal(formatCompact(12_500), "12.500");
  assert.equal(formatCompact(null), "—");
  assert.equal(formatCompactAmount(200_000_000, "đ"), "200 tr đ");
  assert.equal(formatCompactAmount(null, "đ"), "—");
});
