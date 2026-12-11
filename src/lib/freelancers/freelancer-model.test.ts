// node:test — chạy: npx tsx --test src/lib/freelancers/freelancer-model.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  FREELANCER_EMAIL_INVALID,
  FREELANCER_NAME_REQUIRED,
  FREELANCER_PHONE_INVALID,
  FREELANCER_TOO_LONG,
  canManageFreelancer,
  freelancerChoices,
  freelancerContactLine,
  freelancerInputProblem,
  freelancerInputSchema,
  rejectedFreelancerIds,
  toFreelancerView,
  upsertFreelancer,
} from "./freelancer-model";

test("form freelancer: tên bắt buộc (cắt khoảng trắng), ô trống → null, email / SĐT sai → báo lỗi, không lưu (AC3)", () => {
  assert.equal(freelancerInputProblem({ name: "" }), FREELANCER_NAME_REQUIRED);
  assert.equal(freelancerInputProblem({ name: "   " }), FREELANCER_NAME_REQUIRED);
  assert.equal(freelancerInputProblem({ name: "FL Test", email: "abc" }), FREELANCER_EMAIL_INVALID);
  assert.equal(freelancerInputProblem({ name: "FL Test", email: "a@b" }), FREELANCER_EMAIL_INVALID);
  assert.equal(freelancerInputProblem({ name: "FL Test", phone: "09x" }), FREELANCER_PHONE_INVALID);
  assert.equal(freelancerInputProblem({ name: "x".repeat(121) }), FREELANCER_TOO_LONG);
  assert.equal(freelancerInputProblem({ name: "FL Test", note: "y".repeat(501) }), FREELANCER_TOO_LONG);
  assert.equal(freelancerInputProblem({ name: "FL Test" }), null);
  assert.deepEqual(freelancerInputSchema.parse({ name: "  FL Test ", phone: " ", email: " fl@test.vn ", note: "" }), {
    name: "FL Test",
    phone: null,
    email: "fl@test.vn",
    note: null,
  });
  assert.deepEqual(freelancerInputSchema.parse({ name: "A", phone: "+84 (90) 123-45.67" }).phone, "+84 (90) 123-45.67");
  // Không có trường lạ (CCCD, số tài khoản…).
  assert.equal(freelancerInputSchema.safeParse({ name: "A", idCard: "0123" }).success, false);
});

test("sửa / ẩn: chỉ người tạo hoặc Admin (AC6)", () => {
  assert.equal(canManageFreelancer({ userId: "u1", isAdmin: false }, { createdById: "u1" }), true);
  assert.equal(canManageFreelancer({ userId: "u2", isAdmin: false }, { createdById: "u1" }), false);
  assert.equal(canManageFreelancer({ userId: "u2", isAdmin: true }, { createdById: "u1" }), true);
  assert.equal(canManageFreelancer({ userId: "u2", isAdmin: false }, { createdById: null }), false);
  const view = toFreelancerView(
    { id: "f1", name: "FL", phone: null, email: null, note: null, archivedAt: new Date(), createdById: "u1" },
    { userId: "u2", isAdmin: false },
  );
  assert.equal(view.archived, true);
  assert.equal(view.canManage, false);
  assert.ok(!("createdById" in view));
});

test("lưu việc: freelancer mới phải đang dùng; freelancer đã ẩn gắn từ trước vẫn giữ được (AC7)", () => {
  const active = new Set(["a"]);
  assert.deepEqual(rejectedFreelancerIds(["a"], [], active), []);
  assert.deepEqual(rejectedFreelancerIds(["a", "hidden"], [], active), ["hidden"]);
  assert.deepEqual(rejectedFreelancerIds(["a", "hidden"], ["hidden"], active), []);
  assert.deepEqual(rejectedFreelancerIds([], ["hidden"], active), []);
  assert.deepEqual(rejectedFreelancerIds(["x", "x"], [], active), ["x"]);
});

test("ô chọn: freelancer đã ẩn không mời chọn mới, trừ khi đang gắn; xếp theo tên", () => {
  const dir = [
    { id: "b", name: "Bình", archived: false },
    { id: "h", name: "Ẩn", archived: true },
    { id: "a", name: "An", archived: false },
  ];
  assert.deepEqual(freelancerChoices(dir, []).map((f) => f.id), ["a", "b"]);
  assert.deepEqual(freelancerChoices(dir, ["h"]).map((f) => f.id), ["a", "h", "b"]); // "Ẩn" xếp theo tiếng Việt (trước "Bình")
});

test("dòng liên hệ khi rê chuột + cập nhật danh bạ sau khi thêm / sửa", () => {
  assert.equal(freelancerContactLine({ phone: "090", email: "a@b.vn" }), "090 · a@b.vn");
  assert.equal(freelancerContactLine({ phone: null, email: "a@b.vn" }), "a@b.vn");
  assert.equal(freelancerContactLine({ phone: null, email: null }), "");
  const list = [{ id: "a", name: "An" }];
  assert.deepEqual(upsertFreelancer(list, { id: "b", name: "Bình" }), [{ id: "a", name: "An" }, { id: "b", name: "Bình" }]);
  assert.deepEqual(upsertFreelancer(list, { id: "a", name: "An 2" }), [{ id: "a", name: "An 2" }]);
});
