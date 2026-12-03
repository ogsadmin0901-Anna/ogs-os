import { test } from "node:test";
import assert from "node:assert/strict";
import { approvingEditFields, editApproval, type EditApprovalFacts, type PlanItemState } from "./plan-item";

const base: EditApprovalFacts = {
  state: "de-xuat",
  isEpic: false,
  parentState: null,
  canReview: true,
  canReviewParent: true,
  approvingEdit: true,
};

const NONE = { approveItem: false, approveParent: false };

test("editApproval: người duyệt sửa việc chờ duyệt / cần sửa → duyệt việc", () => {
  for (const state of ["de-xuat", "can-sua"] as const) {
    assert.deepEqual(editApproval({ ...base, state }), { approveItem: true, approveParent: false });
  }
});

test("editApproval: Epic cha đã duyệt / Epic người tạo → chỉ duyệt việc", () => {
  for (const parentState of [null, "da-duyet"] as const) {
    assert.deepEqual(editApproval({ ...base, parentState }), { approveItem: true, approveParent: false });
  }
});

test("editApproval: không phải người duyệt → giữ nguyên (vẫn sửa được như cũ)", () => {
  assert.deepEqual(editApproval({ ...base, canReview: false }), NONE);
});

test("editApproval: sửa trường không tính (vd nhãn, ngày bắt đầu) → không duyệt", () => {
  assert.deepEqual(editApproval({ ...base, approvingEdit: false }), NONE);
});

test("editApproval: việc người tạo / đã duyệt / đã bỏ → không đổi (đã bỏ chỉ Khôi phục mới về)", () => {
  for (const state of [null, "da-duyet", "da-bo"] as (PlanItemState | null)[]) {
    assert.deepEqual(editApproval({ ...base, state }), NONE);
  }
});

test("editApproval: Epic cha còn chờ duyệt / cần sửa + người sửa duyệt được Epic → duyệt cả Epic và việc", () => {
  for (const parentState of ["de-xuat", "can-sua"] as const) {
    assert.deepEqual(editApproval({ ...base, parentState }), { approveItem: true, approveParent: true });
  }
});

test("editApproval: Epic cha chờ duyệt mà người sửa không duyệt được Epic → giữ plan_state của việc", () => {
  assert.deepEqual(editApproval({ ...base, parentState: "de-xuat", canReviewParent: false }), NONE);
});

test("editApproval: Epic cha đã bỏ → không duyệt việc (Epic phải Khôi phục trước)", () => {
  assert.deepEqual(editApproval({ ...base, parentState: "da-bo" }), NONE);
});

test("editApproval: chính Epic chờ duyệt → duyệt Epic, không xét cha", () => {
  assert.deepEqual(editApproval({ ...base, isEpic: true, parentState: "de-xuat", canReviewParent: false }), {
    approveItem: true,
    approveParent: false,
  });
});

test("approvingEditFields: chỉ trường thật sự đổi trong danh sách tính là duyệt", () => {
  const current = {
    title: "A",
    description: null,
    assigneeId: "u1",
    sprintId: null,
    points: 3,
    deadline: new Date("2026-11-20T00:00:00Z"),
    estimate: null,
    priority: "MEDIUM",
    typeId: "t1",
    status: "TODO",
  };
  assert.deepEqual(approvingEditFields(current, {}), []);
  // Gửi lại đúng giá trị cũ (form lưu cả bộ) → không tính.
  assert.deepEqual(
    approvingEditFields(current, { title: "A", assigneeId: "u1", deadline: new Date("2026-11-20T00:00:00Z"), description: "" }),
    [],
  );
  assert.deepEqual(approvingEditFields(current, { title: "B" }), ["title"]);
  assert.deepEqual(approvingEditFields(current, { assigneeId: null, sprintId: "s1" }), ["assigneeId", "sprintId"]);
  assert.deepEqual(approvingEditFields(current, { deadline: new Date("2026-11-21T00:00:00Z") }), ["deadline"]);
  assert.deepEqual(approvingEditFields(current, { status: "IN_PROGRESS" }), ["status"]);
  assert.deepEqual(approvingEditFields(current, { description: "<p>spec</p>", priority: "HIGH", typeId: "t2" }), [
    "description",
    "priority",
    "typeId",
  ]);
  assert.deepEqual(approvingEditFields(current, { points: 5, estimate: 4 }), ["points", "estimate"]);
  assert.deepEqual(approvingEditFields({ ...current, specHtml: null }, { specHtml: "<html></html>" }), ["specHtml"]);
  // Trường khác (ngày bắt đầu, người phụ trách…) không tính.
  assert.deepEqual(approvingEditFields(current, { startDate: new Date(), managerId: "u2" } as Record<string, unknown>), []);
});
