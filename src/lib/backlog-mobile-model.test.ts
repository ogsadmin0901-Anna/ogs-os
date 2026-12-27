import { test } from "node:test";
import assert from "node:assert/strict";
import { foldEmptySection, mobileDue, visibleOnMobile } from "./backlog-mobile-model";

const items = [
  { id: "a", status: "TODO" },
  { id: "b", status: "DONE" },
  { id: "c", status: "CANCELLED" },
  { id: "d", status: "IN_PROGRESS" },
];

test("visibleOnMobile: công tắc tắt → ẩn việc Xong / Huỷ; bật → hiện đủ", () => {
  assert.deepEqual(visibleOnMobile(items, false).map((s) => s.id), ["a", "d"]);
  assert.deepEqual(visibleOnMobile(items, true).map((s) => s.id), ["a", "b", "c", "d"]);
});

test("foldEmptySection: chỉ thu nhóm rỗng trên điện thoại, chưa mở tay, không đang tạo việc", () => {
  const base = { mobile: true, shown: 0, creatingHere: false, openedByUser: false };
  assert.equal(foldEmptySection(base), true);
  assert.equal(foldEmptySection({ ...base, mobile: false }), false);
  assert.equal(foldEmptySection({ ...base, shown: 2 }), false);
  assert.equal(foldEmptySection({ ...base, creatingHere: true }), false);
  assert.equal(foldEmptySection({ ...base, openedByUser: true }), false);
});

test("mobileDue: dd/MM, trễ hạn chỉ khi chưa đóng và hạn trước hôm nay", () => {
  const today = "2026-12-26";
  assert.deepEqual(mobileDue({ deadline: null, status: "TODO" }, today), { label: null, overdue: false });
  assert.deepEqual(mobileDue({ deadline: "2026-12-20T00:00:00.000Z", status: "TODO" }, today), { label: "20/12", overdue: true });
  assert.deepEqual(mobileDue({ deadline: new Date("2026-12-20T00:00:00.000Z"), status: "DONE" }, today), { label: "20/12", overdue: false });
  assert.deepEqual(mobileDue({ deadline: "2026-12-26T00:00:00.000Z", status: "TODO" }, today), { label: "26/12", overdue: false });
  assert.deepEqual(mobileDue({ deadline: "2027-01-05T00:00:00.000Z", status: "TODO" }, today), { label: "05/01", overdue: false });
});
