// node:test — chạy: npx tsx --test src/lib/sprint-visibility.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { isSprintShownByDefault } from "@/lib/sprint-visibility";

const TODAY = "2026-11-05";

test("sprint đang chạy / sắp tới luôn hiện", () => {
  assert.equal(isSprintShownByDefault({ status: "ACTIVE", endDate: "2026-01-01" }, TODAY), true);
  assert.equal(isSprintShownByDefault({ status: "PLANNING", endDate: null }, TODAY), true);
});

test("sprint đã xong: chỉ hiện khi kết thúc trong 7 ngày gần đây", () => {
  assert.equal(isSprintShownByDefault({ status: "COMPLETED", endDate: "2026-10-29" }, TODAY), true);
  assert.equal(isSprintShownByDefault({ status: "COMPLETED", endDate: "2026-10-28" }, TODAY), false);
  assert.equal(isSprintShownByDefault({ status: "COMPLETED", endDate: new Date("2026-11-01T00:00:00Z") }, TODAY), true);
});

test("sprint đã xong không có ngày kết thúc: xét theo lúc sửa gần nhất (giờ VN)", () => {
  assert.equal(isSprintShownByDefault({ status: "COMPLETED", endDate: null, updatedAt: "2026-10-01T03:00:00Z" }, TODAY), false);
  assert.equal(isSprintShownByDefault({ status: "COMPLETED", endDate: null, updatedAt: "2026-11-04T20:00:00Z" }, TODAY), true);
  assert.equal(isSprintShownByDefault({ status: "COMPLETED", endDate: null }, TODAY), true);
});
