import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeIdempotencyKey } from "@/lib/tasks/task-area-model";
import {
  brandIdempotencyKey,
  brandRuns,
  brandSelectionLabel,
  createPerBrand,
  summarizeBrandOutcomes,
  toggleBrandId,
  withBrandId,
} from "./multi-brand-model";

const BRANDS = [
  { id: "b1", name: "Collagen" },
  { id: "b2", name: "Nghệ" },
  { id: "b3", name: "Sâm" },
];

test("OGS-332: không tick nhãn → 1 lần tạo không gắn nhãn; tick nhiều → mỗi nhãn 1 lần, bỏ trùng", () => {
  assert.deepEqual(brandRuns([]), [null]);
  assert.deepEqual(brandRuns(["b1"]), ["b1"]);
  assert.deepEqual(brandRuns(["b2", "b1", "b2", ""]), ["b2", "b1"]);
});

test("OGS-332: tick / bỏ tick / thêm nhãn mới được tick luôn", () => {
  assert.deepEqual(toggleBrandId(["b1"], "b2"), ["b1", "b2"]);
  assert.deepEqual(toggleBrandId(["b1", "b2"], "b1"), ["b2"]);
  assert.deepEqual(withBrandId(["b1"], "b1"), ["b1"]);
  assert.deepEqual(withBrandId(["b1"], "b9"), ["b1", "b9"]);
});

test("OGS-332: khoá chống trùng riêng từng nhãn, vẫn đúng dạng máy chủ nhận", () => {
  const base = "3f2b8c1e-8a4d-4c3b-9d2e-1a2b3c4d5e6f";
  const k1 = brandIdempotencyKey(base, "cmb1x2y3z4a5b6c7d8e9f0g1h");
  const k2 = brandIdempotencyKey(base, "cmb9x8y7z6a5b4c3d2e1f0g9h");
  assert.notEqual(k1, k2);
  assert.equal(brandIdempotencyKey(base, null), base);
  assert.equal(normalizeIdempotencyKey(k1), k1);
});

test("OGS-332: một nhãn lỗi không chặn nhãn khác; còn tick đúng nhãn lỗi", async () => {
  const calls: (string | null)[] = [];
  const outcomes = await createPerBrand(["b1", "b2", "b3"], async (brandId) => {
    calls.push(brandId);
    if (brandId === "b2") throw new Error("hỏng");
    return `TASK-${brandId}`;
  });
  assert.deepEqual(calls, ["b1", "b2", "b3"]);
  const s = summarizeBrandOutcomes(outcomes);
  assert.deepEqual(s.created.map((c) => c.value), ["TASK-b1", "TASK-b3"]);
  assert.deepEqual(s.failed.map((f) => f.brandId), ["b2"]);
  assert.deepEqual(s.remainingBrandIds, ["b2"]);
});

test("OGS-332: tất cả tạo xong → không còn nhãn nào tick", async () => {
  const s = summarizeBrandOutcomes(await createPerBrand(["b1", "b2"], async (b) => b));
  assert.equal(s.failed.length, 0);
  assert.deepEqual(s.remainingBrandIds, []);
});

test("OGS-332: chữ ô Nhãn — trống / tên nhãn / dạng gọn 'N nhãn' (bỏ id không còn trong danh sách)", () => {
  assert.deepEqual(brandSelectionLabel([], BRANDS), { kind: "none" });
  assert.deepEqual(brandSelectionLabel(["gone"], BRANDS), { kind: "none" });
  assert.deepEqual(brandSelectionLabel(["b2", "gone"], BRANDS), { kind: "one", name: "Nghệ" });
  assert.deepEqual(brandSelectionLabel(["b1", "b2", "b3"], BRANDS), { kind: "many", count: 3 });
});
