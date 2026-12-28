import { test } from "node:test";
import assert from "node:assert/strict";
import { canRemoveLabel, creatableLabelName, pickableLabels, withLabel, withoutLabel, type LabelItem } from "./work-item-labels-model";

const L = (id: string, name: string): LabelItem => ({ id, name, color: "#3b82f6" });
const space = [L("1", "Giao diện"), L("2", "backend"), L("3", "ai:dang-code"), L("4", "Gấp")];

test("pickableLabels: bỏ nhãn đã gắn và nhãn ai:*, xếp theo tên", () => {
  const out = pickableLabels(space, [L("4", "Gấp")], "");
  assert.deepEqual(out.map((l) => l.id), ["2", "1"]);
});

test("pickableLabels: lọc theo chữ đang gõ, không phân biệt hoa thường", () => {
  assert.deepEqual(pickableLabels(space, [], "GIAO").map((l) => l.id), ["1"]);
  assert.deepEqual(pickableLabels(space, [], "  back ").map((l) => l.id), ["2"]);
  assert.deepEqual(pickableLabels(space, [], "ai:"), []);
});

test("creatableLabelName: tên mới hợp lệ → tên đã bỏ khoảng trắng", () => {
  assert.equal(creatableLabelName("  Khách VIP ", space), "Khách VIP");
});

test("creatableLabelName: trống / trùng tên (không phân biệt hoa thường) / ai:* / quá 50 ký tự → null", () => {
  assert.equal(creatableLabelName("   ", space), null);
  assert.equal(creatableLabelName("BACKEND", space), null);
  assert.equal(creatableLabelName("giao diện", space), null);
  assert.equal(creatableLabelName("AI:moi", space), null);
  assert.equal(creatableLabelName("x".repeat(51), space), null);
  assert.equal(creatableLabelName("x".repeat(50), space), "x".repeat(50));
});

test("canRemoveLabel: nhãn ai:* khoá, nhãn thường gỡ được", () => {
  assert.equal(canRemoveLabel(L("3", "ai:dang-code")), false);
  assert.equal(canRemoveLabel(L("1", "Giao diện")), true);
});

test("withLabel / withoutLabel: không trùng, xếp theo tên", () => {
  const a = withLabel([L("4", "Gấp")], L("2", "backend"));
  assert.deepEqual(a.map((l) => l.id), ["2", "4"]);
  assert.deepEqual(withLabel(a, L("2", "backend")).map((l) => l.id), ["2", "4"]);
  assert.deepEqual(withoutLabel(a, "2").map((l) => l.id), ["4"]);
});
