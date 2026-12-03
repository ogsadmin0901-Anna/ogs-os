// node:test — chạy: npx tsx --tsconfig tsconfig.json --test src/lib/product-roadmap-filters.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parseProductKey,
  parseRoadmapFilters,
  roadmapFiltersToSearch,
  roadmapProductSearch,
} from "@/lib/product-roadmap-filters";
import { DEFAULT_ROADMAP_FILTERS } from "@/lib/product-roadmap-types";

test("mặc định không ghi lên URL; giữ ?product=, bỏ tham số của bản Gantt cũ", () => {
  assert.equal(roadmapFiltersToSearch("?product=p1&month=2026-10&undecided=1&goal=g1", DEFAULT_ROADMAP_FILTERS, "u1"), "?product=p1");
});

test("round-trip + bí danh me", () => {
  const f = { group: "none" as const, assignees: ["u1"], q: "login", showDone: true };
  const search = roadmapFiltersToSearch("", f, "u1");
  assert.equal(search, "?group=none&assignee=me&q=login&done=1");
  assert.deepEqual(parseRoadmapFilters(Object.fromEntries(new URLSearchParams(search)), "u1"), f);
  // Nhiều người → ghi id thật (link chia sẻ mở đúng những người đó).
  assert.equal(roadmapFiltersToSearch("", { ...f, assignees: ["u1", "u2"] }, "u1").includes("assignee=u1%2Cu2"), true);
});

test("giá trị sai bị bỏ, danh sách bỏ trùng + tối đa 50", () => {
  const many = Array.from({ length: 80 }, (_, i) => `u${i}`).join(",");
  const f = parseRoadmapFilters({ group: "weird", assignee: `u1,u1,{bad},${many}`, done: "yes" }, null);
  assert.equal(f.group, "goal");
  // "Theo space" cũ (trang /roadmap chung) → mặc định.
  assert.equal(parseRoadmapFilters({ group: "space" }, null).group, "goal");
  assert.equal(f.showDone, false);
  assert.equal(f.assignees.length, 50);
  assert.equal(f.assignees.filter((a) => a === "u1").length, 1);
  assert.ok(!f.assignees.includes("{bad}"));
});

test("product key: none / id hợp lệ / all / sai → null (= tất cả)", () => {
  assert.equal(parseProductKey("none"), "none");
  assert.equal(parseProductKey("all"), null);
  assert.equal(parseProductKey("cm9abc_12-x"), "cm9abc_12-x");
  assert.equal(parseProductKey("a b"), null);
  assert.equal(parseProductKey(undefined), null);
});

test("đổi sản phẩm giữ nhóm / đã xong / người, bỏ tìm kiếm + tham số cũ; 'tất cả' bỏ ?product=", () => {
  const next = roadmapProductSearch("?product=a&month=2026-10&scale=week&group=none&goal=g1&q=x&done=1&assignee=me", "b");
  assert.equal(next, "?product=b&group=none&done=1&assignee=me");
  assert.equal(roadmapProductSearch("?product=a&done=1", "all"), "?done=1");
  assert.equal(roadmapProductSearch("?product=a&q=x", "all"), "");
});
