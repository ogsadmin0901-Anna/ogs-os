// node:test — chạy: npx tsx --test src/lib/crm/customer-group-model.test.ts (EXC-2176)
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  NO_GROUP_LABEL,
  groupSelectOptions,
  isDuplicateGroupName,
  namesLogValue,
  productLineChips,
  sameIdSet,
  sortNamesVi,
  uniqueIds,
} from "./customer-group-model";

test("productLineChips: 5 line → hiện 3 chip và +2 (AC2)", () => {
  assert.deepEqual(productLineChips(["A", "B", "C", "D", "E"]), { shown: ["A", "B", "C"], more: 2 });
});

test("productLineChips: ≤ 3 line → hiện hết, không có +n; rỗng → không hiện gì", () => {
  assert.deepEqual(productLineChips(["A", "B"]), { shown: ["A", "B"], more: 0 });
  assert.deepEqual(productLineChips(["A", "B", "C"]), { shown: ["A", "B", "C"], more: 0 });
  assert.deepEqual(productLineChips([]), { shown: [], more: 0 });
});

test("sortNamesVi: sắp ABC tiếng Việt, không đổi mảng gốc", () => {
  const src = ["Vải", "Bàn", "Đèn", "Cơ"];
  assert.deepEqual(sortNamesVi(src), ["Bàn", "Cơ", "Đèn", "Vải"]);
  assert.deepEqual(src, ["Vải", "Bàn", "Đèn", "Cơ"]);
});

test("sameIdSet: không kể thứ tự / trùng; khác số phần tử là khác", () => {
  assert.equal(sameIdSet(["a", "b"], ["b", "a"]), true);
  assert.equal(sameIdSet(["a", "a", "b"], ["b", "a"]), true);
  assert.equal(sameIdSet([], []), true);
  assert.equal(sameIdSet(["a"], ["a", "b"]), false);
  assert.equal(sameIdSet(["a", "c"], ["a", "b"]), false);
});

test("uniqueIds: bỏ trùng, giữ thứ tự gửi", () => {
  assert.deepEqual(uniqueIds(["b", "a", "b"]), ["b", "a"]);
});

test("namesLogValue: ghép tên theo ABC; rỗng → null; cắt 1000 ký tự", () => {
  assert.equal(namesLogValue(["Vải", "Bàn"]), "Bàn, Vải");
  assert.equal(namesLogValue([]), null);
  assert.equal(namesLogValue(["x".repeat(800), "y".repeat(800)])?.length, 1000);
});

test("isDuplicateGroupName: không phân biệt hoa thường / dấu cách thừa; bỏ qua nhóm đang sửa", () => {
  const groups = [{ id: "g1", name: "Club lớn" }, { id: "g2", name: "Đại lý" }];
  assert.equal(isDuplicateGroupName("  club   LỚN ", groups), true);
  assert.equal(isDuplicateGroupName("Club lớn", groups, "g1"), false);
  assert.equal(isDuplicateGroupName("Khách lẻ", groups), false);
});

test("groupSelectOptions: có 'Chưa có nhóm' đầu tiên, ẩn nhóm ngừng dùng trừ nhóm khách đang ở", () => {
  const groups = [
    { id: "g1", name: "A", active: true },
    { id: "g2", name: "B", active: false },
  ];
  assert.deepEqual(groupSelectOptions(groups, null), [
    { value: "", label: NO_GROUP_LABEL },
    { value: "g1", label: "A" },
  ]);
  assert.deepEqual(groupSelectOptions(groups, "g2").map((o) => o.value), ["", "g1", "g2"]);
});
