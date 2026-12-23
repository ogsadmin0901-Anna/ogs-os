import { test } from "node:test";
import assert from "node:assert/strict";
import { applyCounts, brandPlatforms, parseRowId, previewRows, rowIdOf } from "./checklist-rows-model";

const steps = [
  { id: "p1", stepKey: "daily", order: 1, platform: "all", parentStepKey: null },
  { id: "c1", stepKey: "daily-cs", order: 2, platform: "all", parentStepKey: "daily" },
  { id: "p2", stepKey: "report", order: 3, platform: "none", parentStepKey: null },
];

test("dòng xem trước: bước mỗi sàn tách theo sàn của Nhãn, mục con nằm dưới dòng cha cùng sàn", () => {
  const rows = previewRows(steps, ["shopee", "tiktok"]);
  assert.deepEqual(
    rows.map((r) => [r.rowId, r.parentRowId]),
    [
      ["p1@shopee", null],
      ["c1@shopee", "p1@shopee"],
      ["p1@tiktok", null],
      ["c1@tiktok", "p1@tiktok"],
      ["p2", null],
    ],
  );
  // Nhãn chưa có sàn → bước mỗi sàn thành 1 dòng không sàn.
  assert.deepEqual(previewRows(steps, []).map((r) => r.rowId), ["p1", "c1", "p2"]);
  // Mẫu cũ: mỗi bước 1 dòng, mã = id bước.
  assert.deepEqual(previewRows([{ id: "a", stepKey: "a", order: 1, platform: null, parentStepKey: null }], ["shopee"]).map((r) => r.rowId), ["a"]);
});

test("mã dòng ↔ id bước + sàn", () => {
  assert.equal(rowIdOf("s", "tiktok"), "s@tiktok");
  assert.deepEqual(parseRowId("s@tiktok"), { stepId: "s", platform: "tiktok" });
  assert.deepEqual(parseRowId("s"), { stepId: "s", platform: null });
  assert.deepEqual(parseRowId("s@lazada"), { stepId: "s", platform: null });
});

test("3 ô đếm: việc con chỉ tính khi dòng cha đang tích; việc lặp = chu kỳ ngày / tuần / tháng", () => {
  const rows = [
    { id: "a", parentId: null, cycle: "daily" },
    { id: "a1", parentId: "a", cycle: "daily" },
    { id: "b", parentId: null, cycle: "campaign" },
    { id: "b1", parentId: "b", cycle: "campaign" },
  ];
  assert.deepEqual(applyCounts(rows, new Set(["a", "a1", "b1"])), { main: 1, sub: 1, recurring: 1 });
});

test("sàn của Nhãn = kênh + sàn đang bật", () => {
  assert.deepEqual(brandPlatforms(["TIKTOK_SHOP", "FACEBOOK"], []), ["tiktok"]);
  assert.deepEqual(brandPlatforms([], ["tiktok", "shopee"]), ["shopee", "tiktok"]);
});
