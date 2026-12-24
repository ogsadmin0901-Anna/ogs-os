import { test } from "node:test";
import assert from "node:assert/strict";
import {
  TASK_APPROVAL_MSG,
  approvalDecideError,
  approvalLockError,
  approvalSteps,
  approveOutcome,
  canDecideApproval,
  commentBodyError,
  currentRoundRecords,
  pendingApprovalLevel,
  resultInputError,
  skipsManagerLevel,
  submitReviewerError,
  type ApprovalActor,
  type ApprovalRecord,
  type ApprovalSubject,
} from "./task-approval-model";

const subject: ApprovalSubject = { status: "IN_REVIEW", spaceType: "SCRUM", reviewerId: "m1", reviewerIsCeo: false };
const at = (min: number) => new Date(Date.UTC(2026, 11, 19, 8, min));
const rec = (level: number, decision: string, min: number, approverId = "x"): ApprovalRecord => ({ level, decision, approverId, decidedAt: at(min) });

const manager: ApprovalActor = { id: "m1", isCeo: false, isAgent: false };
const ceo: ApprovalActor = { id: "ceo", isCeo: true, isAgent: false };
const staff: ApprovalActor = { id: "u9", isCeo: false, isAgent: false };
const bot: ApprovalActor = { id: "bot", isCeo: true, isAgent: true };
const people = { assigneeId: "a1", reviewerId: "m1" };

test("bỏ cấp 1: HR & FIN, chưa có Người duyệt, Người duyệt là CEO", () => {
  assert.equal(skipsManagerLevel(subject), false);
  assert.equal(skipsManagerLevel({ ...subject, spaceType: "HR_FIN" }), true);
  assert.equal(skipsManagerLevel({ ...subject, reviewerId: null }), true);
  assert.equal(skipsManagerLevel({ ...subject, reviewerIsCeo: true }), true);
});

test("vòng hiện tại: chỉ dòng quyết sau lần vào Chờ duyệt gần nhất", () => {
  const rows = [rec(1, "APPROVED", 5), rec(2, "CHANGES_REQUESTED", 6), rec(1, "APPROVED", 12)];
  assert.deepEqual(currentRoundRecords(rows, at(10)).map((r) => r.decidedAt), [at(12)]);
  assert.equal(currentRoundRecords(rows, null).length, 3);
  assert.equal(currentRoundRecords(rows, at(20)).length, 0);
});

test("cấp đang chờ: việc thường chờ cấp 1 → Manager duyệt → chờ CEO", () => {
  assert.equal(pendingApprovalLevel(subject, []), 1);
  assert.equal(pendingApprovalLevel(subject, [rec(1, "APPROVED", 1)]), 2);
  // Dữ liệu cũ đang Chờ duyệt chưa có dòng nào: HR & FIN / chưa có Người duyệt → chờ CEO.
  assert.equal(pendingApprovalLevel({ ...subject, spaceType: "HR_FIN" }, []), 2);
  assert.equal(pendingApprovalLevel({ ...subject, reviewerId: null }, []), 2);
  assert.equal(pendingApprovalLevel({ ...subject, reviewerIsCeo: true }, []), 2);
});

test("cấp đang chờ: không ở Chờ duyệt / vòng đã chốt → null", () => {
  assert.equal(pendingApprovalLevel({ ...subject, status: "IN_PROGRESS" }, []), null);
  assert.equal(pendingApprovalLevel(subject, [rec(2, "APPROVED", 1)]), null);
  assert.equal(pendingApprovalLevel(subject, [rec(1, "CHANGES_REQUESTED", 1)]), null);
});

test("ai được quyết: cấp 1 = Người duyệt / CEO / Quản trị; cấp 2 = CEO / Quản trị", () => {
  assert.equal(approvalDecideError(1, { ...people, actor: manager }), null);
  assert.equal(approvalDecideError(1, { ...people, actor: ceo }), null);
  assert.equal(approvalDecideError(1, { ...people, actor: staff }), TASK_APPROVAL_MSG.level1Denied);
  assert.equal(approvalDecideError(2, { ...people, actor: manager }), TASK_APPROVAL_MSG.level2Denied);
  assert.equal(approvalDecideError(2, { ...people, actor: ceo }), null);
  assert.equal(canDecideApproval(2, { ...people, actor: staff }), false);
});

test("ai được quyết: bot không duyệt, người làm không tự duyệt (kể cả CEO), việc đã đổi → stale", () => {
  assert.equal(approvalDecideError(2, { ...people, actor: bot }), TASK_APPROVAL_MSG.level2Denied);
  assert.equal(approvalDecideError(1, { ...people, actor: bot }), TASK_APPROVAL_MSG.level1Denied);
  assert.equal(approvalDecideError(2, { ...people, assigneeId: "ceo", actor: ceo }), TASK_APPROVAL_MSG.selfApprove);
  assert.equal(approvalDecideError(1, { assigneeId: "m1", reviewerId: "m1", actor: manager }), TASK_APPROVAL_MSG.selfApprove);
  assert.equal(approvalDecideError(null, { ...people, actor: ceo }), TASK_APPROVAL_MSG.stale);
});

test("HR & FIN: Người duyệt cũ / chủ space không phải CEO → bị chặn (chỉ chờ cấp CEO)", () => {
  const level = pendingApprovalLevel({ ...subject, spaceType: "HR_FIN" }, []);
  assert.equal(approvalDecideError(level, { ...people, actor: manager }), TASK_APPROVAL_MSG.level2Denied);
  assert.equal(approvalDecideError(level, { ...people, actor: { id: "owner", isCeo: false, isAgent: false } }), TASK_APPROVAL_MSG.level2Denied);
});

test("kết quả bấm Duyệt: Manager cấp 1 → vẫn Chờ duyệt; CEO → Hoàn thành, ghi cấp 2", () => {
  assert.deepEqual(approveOutcome(1, false), { level: 1, toStatus: "IN_REVIEW" });
  assert.deepEqual(approveOutcome(1, true), { level: 2, toStatus: "DONE" });
  assert.deepEqual(approveOutcome(2, true), { level: 2, toStatus: "DONE" });
});

test("khoá Chờ duyệt → Hoàn thành ở đường khác: chỉ CEO / Quản trị", () => {
  const lock = { fromStatus: "IN_REVIEW", toStatus: "DONE", assigneeId: "a1", assigneeIsAgent: false };
  assert.equal(approvalLockError({ ...lock, actor: manager }), TASK_APPROVAL_MSG.lockedDone);
  assert.equal(approvalLockError({ ...lock, actor: staff }), TASK_APPROVAL_MSG.lockedDone);
  assert.equal(approvalLockError({ ...lock, actor: bot }), TASK_APPROVAL_MSG.lockedDone);
  assert.equal(approvalLockError({ ...lock, actor: ceo }), null);
  assert.equal(approvalLockError({ ...lock, assigneeId: "ceo", actor: ceo }), TASK_APPROVAL_MSG.selfApprove);
});

test("khoá không đổi luật cho việc không trình / việc của Agent", () => {
  const base = { assigneeId: "a1", assigneeIsAgent: false, actor: staff };
  assert.equal(approvalLockError({ ...base, fromStatus: "IN_PROGRESS", toStatus: "DONE" }), null);
  assert.equal(approvalLockError({ ...base, fromStatus: "TODO", toStatus: "IN_REVIEW" }), null);
  assert.equal(approvalLockError({ ...base, fromStatus: "IN_REVIEW", toStatus: "IN_PROGRESS" }), null);
  assert.equal(approvalLockError({ ...base, fromStatus: "IN_REVIEW", toStatus: "DONE", assigneeIsAgent: true }), null);
});

test("Trình: việc thường bắt buộc Người duyệt, HR & FIN không; Người duyệt ≠ người làm", () => {
  const needReviewer = "need";
  assert.equal(submitReviewerError({ spaceType: "SCRUM", reviewerId: "", assigneeId: "a1", needReviewer }), needReviewer);
  assert.equal(submitReviewerError({ spaceType: "HR_FIN", reviewerId: null, assigneeId: "a1", needReviewer }), null);
  assert.equal(submitReviewerError({ spaceType: "SCRUM", reviewerId: "a1", assigneeId: "a1", needReviewer }), TASK_APPROVAL_MSG.selfReviewer);
  assert.equal(submitReviewerError({ spaceType: "SCRUM", reviewerId: "m1", assigneeId: "a1", needReviewer }), null);
});

test("khối duyệt 2 cấp: trạng thái từng dòng", () => {
  assert.deepEqual(approvalSteps(subject, []).map((s) => s.state), ["pending", "waiting"]);
  assert.deepEqual(approvalSteps(subject, [rec(1, "APPROVED", 1, "m1")]).map((s) => s.state), ["approved", "pending"]);
  assert.equal(approvalSteps(subject, [rec(1, "APPROVED", 1, "m1")])[0].approverId, "m1");
  assert.deepEqual(approvalSteps({ ...subject, spaceType: "HR_FIN" }, []).map((s) => s.state), ["skipped", "pending"]);
  assert.deepEqual(approvalSteps({ ...subject, reviewerIsCeo: true }, []).map((s) => s.state), ["skipped", "pending"]);
  assert.deepEqual(approvalSteps(subject, [rec(2, "APPROVED", 2, "ceo")]).map((s) => s.state), ["skipped", "approved"]);
});

test("bình luận / kết quả: bắt buộc có chữ", () => {
  assert.equal(commentBodyError("   "), TASK_APPROVAL_MSG.commentEmpty);
  assert.equal(commentBodyError("ok"), null);
  assert.equal(commentBodyError("x".repeat(5001)), TASK_APPROVAL_MSG.commentTooLong);
  assert.equal(resultInputError({ text: " ", links: [" "] }), TASK_APPROVAL_MSG.resultEmpty);
  assert.equal(resultInputError({ text: "Xong báo cáo" }), null);
  assert.equal(resultInputError({ links: ["https://a.vn"] }), null);
  assert.equal(resultInputError({ links: Array.from({ length: 11 }, (_, i) => `https://a.vn/${i}`) }), TASK_APPROVAL_MSG.resultLinksTooMany);
});

test("OGS-201 + OGS-226: CEO V6.3 là người duyệt cấp CEO (việc FIN trình thẳng CEO); CEO cũ và vai khác thì không", async () => {
  const { hasCeoApprovalRole, skipsManagerLevel } = await import("./task-approval-model");
  // OGS-226 (bỏ vai cũ): chỉ CEO V6.3.
  assert.equal(hasCeoApprovalRole(["ceo"]), false);
  assert.equal(hasCeoApprovalRole(["v63_ceo"]), true);
  assert.equal(hasCeoApprovalRole(["accountant", "v63_fin", "hr"]), false);
  assert.equal(skipsManagerLevel({ spaceType: "HR_FIN", reviewerId: "u1", reviewerIsCeo: false }), true);
});
