import { test } from "node:test";
import assert from "node:assert/strict";
import {
  TASK_REVIEW_MSG,
  canDecideTaskReview,
  changeRequestCommentHtml,
  changeRequestReasonError,
  changeRequestReasonOf,
  decisionStatus,
  reviewHeadNotice,
  reviewResultCommentHtml,
  reviewResultErrors,
  reviewStatusOptions,
  spaceUsesTaskReview,
  taskReviewLockError,
  usesTaskReview,
} from "./task-review-model";

const scope = { reviewerId: "r1", assigneeIsAgent: false, spaceType: "SCRUM" };
const lock = { ...scope, fromStatus: "IN_REVIEW", toStatus: "DONE", actorId: "u1", actorIsAdmin: false };

test("luồng Gửi duyệt: có Người duyệt, task người, không phải HR & FIN", () => {
  assert.equal(usesTaskReview(scope), true);
  assert.equal(usesTaskReview({ ...scope, spaceType: "CRM" }), true);
  assert.equal(usesTaskReview({ ...scope, reviewerId: null }), false);
  assert.equal(usesTaskReview({ ...scope, assigneeIsAgent: true }), false);
  assert.equal(usesTaskReview({ ...scope, spaceType: "HR_FIN" }), false);
  assert.equal(spaceUsesTaskReview(null), true);
  assert.equal(spaceUsesTaskReview("HR_FIN"), false);
});

test("Duyệt / Yêu cầu sửa: Người duyệt hoặc Admin (bot không tính Admin)", () => {
  assert.equal(canDecideTaskReview({ reviewerId: "r1", viewerId: "r1", isAdmin: false }), true);
  assert.equal(canDecideTaskReview({ reviewerId: "r1", viewerId: "u1", isAdmin: true }), true);
  assert.equal(canDecideTaskReview({ reviewerId: "r1", viewerId: "u1", isAdmin: false }), false);
  assert.equal(canDecideTaskReview({ reviewerId: "r1", viewerId: "bot", isAdmin: true, viewerIsAgent: true }), false);
  assert.equal(decisionStatus("approve"), "DONE");
  assert.equal(decisionStatus("changes"), "IN_PROGRESS");
});

test("khoá máy chủ: Chờ duyệt → Xong chỉ Người duyệt / Admin", () => {
  assert.equal(taskReviewLockError(lock), TASK_REVIEW_MSG.lockedDone);
  assert.equal(taskReviewLockError({ ...lock, actorId: "r1" }), null);
  assert.equal(taskReviewLockError({ ...lock, actorIsAdmin: true }), null);
  assert.equal(taskReviewLockError({ ...lock, actorIsAdmin: true, actorIsAgent: true }), TASK_REVIEW_MSG.lockedDone);
});

test("khoá chỉ đúng bước Chờ duyệt → Xong của việc theo luồng (Board kéo vào Chờ duyệt, HR & FIN, Agent, không Người duyệt: không khoá)", () => {
  assert.equal(taskReviewLockError({ ...lock, fromStatus: "IN_PROGRESS" }), null);
  assert.equal(taskReviewLockError({ ...lock, fromStatus: "IN_PROGRESS", toStatus: "IN_REVIEW" }), null);
  assert.equal(taskReviewLockError({ ...lock, toStatus: "IN_PROGRESS" }), null);
  assert.equal(taskReviewLockError({ ...lock, reviewerId: null }), null);
  assert.equal(taskReviewLockError({ ...lock, spaceType: "HR_FIN" }), null);
  assert.equal(taskReviewLockError({ ...lock, assigneeIsAgent: true }), null);
});

test("dropdown trạng thái: bỏ Chờ duyệt khi theo luồng, giữ khi việc đang ở đó", () => {
  const options = [{ value: "TODO" }, { value: "IN_REVIEW" }, { value: "DONE" }];
  assert.deepEqual(reviewStatusOptions(options, { reviewFlow: true, status: "TODO" }).map((o) => o.value), ["TODO", "DONE"]);
  assert.deepEqual(reviewStatusOptions(options, { reviewFlow: true, status: "IN_REVIEW" }).map((o) => o.value), ["TODO", "IN_REVIEW", "DONE"]);
  assert.deepEqual(reviewStatusOptions(options, { reviewFlow: false, status: "TODO" }).map((o) => o.value), ["TODO", "IN_REVIEW", "DONE"]);
});

test("kết quả bắt buộc: ít nhất 1 trong link / file / ghi chú", () => {
  assert.equal(reviewResultErrors({}).form, TASK_REVIEW_MSG.needResult);
  assert.equal(reviewResultErrors({ link: "  ", note: " ", files: [] }).form, TASK_REVIEW_MSG.needResult);
  assert.deepEqual(reviewResultErrors({ note: "Đã xong" }), {});
  assert.deepEqual(reviewResultErrors({ link: "drive.google.com/x" }), {});
  assert.deepEqual(reviewResultErrors({ files: [{ fileName: "a.pdf", fileUrl: "https://x/a.pdf" }] }), {});
  assert.ok(reviewResultErrors({ link: "không phải link" }).link);
  assert.ok(reviewResultErrors({ note: "x".repeat(2001) }).note);
});

test("bình luận Kết quả: nhãn, người duyệt, ghi chú, link, file — escape ký tự đặc biệt", () => {
  const html = reviewResultCommentHtml({
    reviewerName: "An <b>",
    note: "Dòng 1\nDòng 2",
    link: "example.com/a",
    files: [{ fileName: "bao-cao.pdf", fileUrl: "https://cdn/x.pdf" }],
  });
  assert.ok(html.startsWith("<p><strong>Kết quả</strong> · Gửi duyệt cho An &lt;b&gt;</p>"));
  assert.ok(html.includes("<p>Dòng 1<br>Dòng 2</p>"));
  assert.ok(html.includes('href="https://example.com/a"'));
  assert.ok(html.includes('<a href="https://cdn/x.pdf" target="_blank" rel="noopener noreferrer nofollow">bao-cao.pdf</a>'));
});

test("Yêu cầu sửa: lý do bắt buộc, lưu bình luận rồi đọc lại đúng nội dung", () => {
  assert.equal(changeRequestReasonError(""), TASK_REVIEW_MSG.needReason);
  assert.equal(changeRequestReasonError("   "), TASK_REVIEW_MSG.needReason);
  assert.equal(changeRequestReasonError("x".repeat(2001)), TASK_REVIEW_MSG.reasonTooLong);
  assert.equal(changeRequestReasonError("Thiếu số liệu"), null);
  const html = changeRequestCommentHtml("  Sửa <bảng> & số\nliệu \"Q4\"  ");
  assert.equal(changeRequestReasonOf(html), 'Sửa <bảng> & số\nliệu "Q4"');
  assert.equal(changeRequestReasonOf("<p>Bình luận thường</p>"), null);
});

test("đầu task: Chờ duyệt → Đã gửi; bị trả sau lần gửi → Cần sửa; gửi lại / Xong → ẩn", () => {
  const t1 = "2026-12-11T01:00:00Z";
  const t2 = "2026-12-11T02:00:00Z";
  assert.deepEqual(reviewHeadNotice({ reviewFlow: true, status: "IN_REVIEW", submittedAt: t1, changeRequestAt: null }), { kind: "pending" });
  assert.deepEqual(reviewHeadNotice({ reviewFlow: true, status: "IN_PROGRESS", submittedAt: t1, changeRequestAt: t2 }), { kind: "changes" });
  assert.equal(reviewHeadNotice({ reviewFlow: true, status: "IN_PROGRESS", submittedAt: t2, changeRequestAt: t1 }), null);
  assert.equal(reviewHeadNotice({ reviewFlow: true, status: "DONE", submittedAt: t1, changeRequestAt: t2 }), null);
  assert.equal(reviewHeadNotice({ reviewFlow: true, status: "TODO", submittedAt: null, changeRequestAt: null }), null);
  assert.equal(reviewHeadNotice({ reviewFlow: false, status: "IN_REVIEW", submittedAt: t1, changeRequestAt: null }), null);
});
