import { test } from "node:test";
import assert from "node:assert/strict";
import {
  FEEDBACK_NO_TARGET_LABEL,
  feedbackTargetsDropOnProjectChange,
  feedbackTargetsText,
  groupFeedbackByTargets,
  visibleFeedbackTargets,
} from "./feedback-targets";

const A = { id: "tA", name: "Người đăng ký" };
const B = { id: "tB", name: "Doanh thu" };
const C = { id: "tC", name: "Club mới" };

test("visibleFeedbackTargets: chỉ giữ chỉ tiêu của dự án hiện tại, theo thứ tự chỉ tiêu của dự án", () => {
  const linked = [
    { ...B, projectId: "p1", sortOrder: 2, createdAt: "2026-11-01T00:00:00Z" },
    { ...C, projectId: "p2", sortOrder: 0, createdAt: "2026-11-01T00:00:00Z" },
    { ...A, projectId: "p1", sortOrder: 1, createdAt: "2026-11-01T00:00:00Z" },
  ];
  assert.deepEqual(visibleFeedbackTargets(linked, "p1"), [A, B]);
});

test("visibleFeedbackTargets: cùng sortOrder thì chỉ tiêu tạo trước lên trước", () => {
  const linked = [
    { ...B, projectId: "p1", sortOrder: 0, createdAt: new Date("2026-11-02T00:00:00Z") },
    { ...A, projectId: "p1", sortOrder: 0, createdAt: new Date("2026-11-01T00:00:00Z") },
  ];
  assert.deepEqual(visibleFeedbackTargets(linked, "p1"), [A, B]);
});

test("visibleFeedbackTargets: feedback không có dự án → không có chỉ tiêu", () => {
  assert.deepEqual(visibleFeedbackTargets([{ ...A, projectId: "p1", sortOrder: 0, createdAt: "2026-11-01" }], null), []);
});

test("feedbackTargetsDropOnProjectChange: đổi hoặc bỏ dự án thì bỏ chỉ tiêu, giữ nguyên dự án thì giữ", () => {
  assert.equal(feedbackTargetsDropOnProjectChange("p1", "p2"), true);
  assert.equal(feedbackTargetsDropOnProjectChange("p1", null), true);
  assert.equal(feedbackTargetsDropOnProjectChange(null, "p1"), true);
  assert.equal(feedbackTargetsDropOnProjectChange("p1", "p1"), false);
  assert.equal(feedbackTargetsDropOnProjectChange(null, null), false);
});

test("feedbackTargetsText: tên các chỉ tiêu cách nhau dấu phẩy, trống khi chưa gắn", () => {
  assert.equal(feedbackTargetsText([A, B]), "Người đăng ký, Doanh thu");
  assert.equal(feedbackTargetsText([]), "");
});

test("groupFeedbackByTargets: feedback gắn nhiều chỉ tiêu nằm ở mọi nhóm, nhóm chưa gắn ở cuối (AC2)", () => {
  const F = { id: "F", targets: [A, B] };
  const G = { id: "G", targets: [] };
  const groups = groupFeedbackByTargets([G, F], [A, B], "__none__");
  assert.deepEqual(
    groups.map((g) => [g.key, g.label, g.items.map((i) => i.id)]),
    [
      ["tA", "Người đăng ký", ["F"]],
      ["tB", "Doanh thu", ["F"]],
      ["__none__", FEEDBACK_NO_TARGET_LABEL, ["G"]],
    ],
  );
});

test("groupFeedbackByTargets: nhóm theo thứ tự chỉ tiêu của dự án, không theo thứ tự gặp", () => {
  const rows = [{ id: "1", targets: [C] }, { id: "2", targets: [B] }, { id: "3", targets: [A, C] }];
  const groups = groupFeedbackByTargets(rows, [A, B, C], "__none__");
  assert.deepEqual(groups.map((g) => g.key), ["tA", "tB", "tC"]);
  assert.deepEqual(groups[2].items.map((i) => i.id), ["1", "3"]);
});

test("groupFeedbackByTargets: không tạo nhóm rỗng; chỉ tiêu lạ (chưa có trong danh sách) xếp sau, trước nhóm chưa gắn", () => {
  const rows = [{ id: "1", targets: [C] }, { id: "2", targets: [] }, { id: "3", targets: [A] }];
  const groups = groupFeedbackByTargets(rows, [A, B], "__none__");
  assert.deepEqual(groups.map((g) => g.key), ["tA", "tC", "__none__"]);
});

test("groupFeedbackByTargets: trùng chỉ tiêu trên 1 feedback không đếm 2 lần; bảng trống → không có nhóm", () => {
  const groups = groupFeedbackByTargets([{ id: "1", targets: [A, A] }], [A], "__none__");
  assert.equal(groups[0].items.length, 1);
  assert.deepEqual(groupFeedbackByTargets([], [A], "__none__"), []);
});
