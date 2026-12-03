// node:test — chạy: npx tsx --test src/lib/sprint-product-goals.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { draftsToGoals, sprintProductGoalsSchema } from "@/lib/sprint-product-goals";

test("draftsToGoals: bỏ dòng trống, cắt khoảng trắng, giữ thứ tự", () => {
  const r = draftsToGoals([
    { key: "1", productId: "ai", goal: "  - Thu thập 1.500 ảnh \n" },
    { key: "2", productId: "", goal: "   " },
    { key: "3", productId: "arx", goal: "- Thuế lên production" },
    { key: "4", productId: "bd", goal: "" },
  ]);
  assert.equal(r.error, null);
  assert.deepEqual(r.goals, [
    { productId: "ai", goal: "- Thu thập 1.500 ảnh" },
    { productId: "arx", goal: "- Thuế lên production" },
  ]);
});

test("draftsToGoals: có goal mà chưa chọn sản phẩm / trùng sản phẩm → lỗi", () => {
  assert.equal(draftsToGoals([{ key: "1", productId: "", goal: "x" }]).error, "Chọn sản phẩm cho goal");
  assert.equal(
    draftsToGoals([
      { key: "1", productId: "ai", goal: "x" },
      { key: "2", productId: "ai", goal: "y" },
    ]).error,
    "Mỗi sản phẩm chỉ 1 goal trong sprint",
  );
});

test("schema: từ chối trùng sản phẩm, key lạ, goal quá dài", () => {
  assert.equal(sprintProductGoalsSchema.safeParse([{ productId: "a", goal: "x" }]).success, true);
  assert.equal(sprintProductGoalsSchema.safeParse([{ productId: "a", goal: "x" }, { productId: "a", goal: "y" }]).success, false);
  assert.equal(sprintProductGoalsSchema.safeParse([{ productId: "a", goal: "x", sprintId: "s" }]).success, false);
  assert.equal(sprintProductGoalsSchema.safeParse([{ productId: "a", goal: "x".repeat(5001) }]).success, false);
});

