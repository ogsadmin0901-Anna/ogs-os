import { test } from "node:test";
import assert from "node:assert/strict";
import { matchesServiceCategory, NO_SERVICE_CATEGORY, serviceCategoryFilterOptions } from "./service-category-filter-model";

const categories = [
  { id: "c1", name: "Creative & Branding Content", active: true },
  { id: "c2", name: "Media Performance", active: false },
  { id: "c3", name: "Affiliate Marketing", active: true },
  { id: "c4", name: "Retainer cũ", active: false },
];

test("lựa chọn: (Chưa có) + dịch vụ đang dùng, giữ thứ tự danh mục", () => {
  assert.deepEqual(serviceCategoryFilterOptions(categories, []), [
    { value: NO_SERVICE_CATEGORY, label: "(Chưa có)" },
    { value: "c1", label: "Creative & Branding Content" },
    { value: "c3", label: "Affiliate Marketing" },
  ]);
});

test("lựa chọn: dịch vụ ngừng dùng chỉ hiện khi còn deal gắn, ghi (ngừng dùng)", () => {
  const values = serviceCategoryFilterOptions(categories, ["c2", null, undefined, "c1"]);
  assert.deepEqual(values.map((o) => o.value), [NO_SERVICE_CATEGORY, "c1", "c2", "c3"]);
  assert.equal(values.find((o) => o.value === "c2")?.label, "Media Performance (ngừng dùng)");
  assert.equal(values.some((o) => o.value === "c4"), false);
});

test("khớp: chưa chọn gì = mọi deal", () => {
  assert.equal(matchesServiceCategory([], "c1"), true);
  assert.equal(matchesServiceCategory([], null), true);
});

test("khớp: chỉ deal có đúng dịch vụ đã chọn", () => {
  assert.equal(matchesServiceCategory(["c1"], "c1"), true);
  assert.equal(matchesServiceCategory(["c1"], "c3"), false);
  assert.equal(matchesServiceCategory(["c1"], null), false);
  assert.equal(matchesServiceCategory(["c1", "c3"], "c3"), true);
});

test("khớp: (Chưa có) = deal chưa gắn dịch vụ", () => {
  assert.equal(matchesServiceCategory([NO_SERVICE_CATEGORY], null), true);
  assert.equal(matchesServiceCategory([NO_SERVICE_CATEGORY], ""), true);
  assert.equal(matchesServiceCategory([NO_SERVICE_CATEGORY], "c1"), false);
});

test("lựa chọn: nhãn theo ngôn ngữ truyền vào", () => {
  const labels = { none: "(None)", inactive: (name: string) => `${name} (inactive)` };
  const values = serviceCategoryFilterOptions(categories, ["c2"], labels);
  assert.equal(values[0].label, "(None)");
  assert.equal(values.find((o) => o.value === "c2")?.label, "Media Performance (inactive)");
});
