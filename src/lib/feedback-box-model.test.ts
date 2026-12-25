import { test } from "node:test";
import assert from "node:assert/strict";
import {
  feedbackBoxCounts,
  feedbackBoxStatus,
  feedbackInboxHref,
  feedbackNotifyContent,
  feedbackNotifyRecipients,
  isFeedbackAdminRole,
  legacyFeedbackSpaceKeys,
  parseFeedbackBoxFilter,
  FEEDBACK_BOX_STATUS_INVALID,
} from "./feedback-box-model";

test("OGS-265 mục 5: quy đổi trạng thái Discovery → trạng thái hộp", () => {
  assert.equal(feedbackBoxStatus({ status: "NEW", workItems: [] }), "new");
  assert.equal(feedbackBoxStatus({ status: "REVIEWING", workItems: [] }), "in_progress");
  assert.equal(feedbackBoxStatus({ status: "DISCOVERY", workItems: [] }), "in_progress");
  assert.equal(feedbackBoxStatus({ status: "REJECTED", workItems: [{ status: "DONE" }] }), "rejected");
  // Đã duyệt: chưa có việc / việc chưa xong → Đang xử lý.
  assert.equal(feedbackBoxStatus({ status: "APPROVED", workItems: [] }), "in_progress");
  assert.equal(feedbackBoxStatus({ status: "APPROVED", workItems: [{ status: "IN_PROGRESS" }] }), "in_progress");
  assert.equal(feedbackBoxStatus({ status: "APPROVED", workItems: [{ status: "DONE" }, { status: "TODO" }] }), "in_progress");
  assert.equal(feedbackBoxStatus({ status: "APPROVED", workItems: [{ status: "CANCELLED" }] }), "in_progress");
  // Đã duyệt + việc Hoàn thành → Đã xong (việc huỷ không tính).
  assert.equal(feedbackBoxStatus({ status: "APPROVED", workItems: [{ status: "DONE" }] }), "done");
  assert.equal(feedbackBoxStatus({ status: "APPROVED", workItems: [{ status: "DONE" }, { status: "CANCELLED" }] }), "done");
  assert.equal(feedbackBoxStatus({ status: "LA", workItems: [] }), "new");
});

test("OGS-265: tham số lọc trạng thái hộp của API agent", () => {
  assert.equal(parseFeedbackBoxFilter(null), null);
  assert.equal(parseFeedbackBoxFilter(" "), null);
  assert.deepEqual(parseFeedbackBoxFilter("new"), ["new"]);
  assert.deepEqual(parseFeedbackBoxFilter("NEW, in_progress,new"), ["new", "in_progress"]);
  assert.throws(() => parseFeedbackBoxFilter("new,xong"), { message: FEEDBACK_BOX_STATUS_INVALID });
});

test("OGS-265 AC5: đếm chưa xem + theo trạng thái", () => {
  const c = feedbackBoxCounts([
    { box: "new", seenAt: null },
    { box: "new", seenAt: "2026-12-25T00:00:00Z" },
    { box: "done", seenAt: null },
  ]);
  assert.deepEqual(c, { all: 3, unseen: 2, new: 2, in_progress: 0, done: 1, rejected: 0 });
});

test("OGS-265 mục 8–9: CEO/Admin, người nhận không gồm người gửi", () => {
  assert.equal(isFeedbackAdminRole({ systemRole: "ADMIN", ceo: false }), true);
  assert.equal(isFeedbackAdminRole({ systemRole: "DEV", ceo: true }), true);
  assert.equal(isFeedbackAdminRole({ systemRole: "DEV", ceo: false }), false);
  assert.deepEqual(feedbackNotifyRecipients(["a", "b", "a", "s"], "s"), ["a", "b"]);
  assert.deepEqual(feedbackNotifyRecipients(["s"], "s"), []);
});

test("OGS-265 AC1: nội dung + link thông báo", () => {
  const c = feedbackNotifyContent({ senderName: "Lan", title: "Nút lưu chậm", descriptionText: "  Bấm   lưu\nmất 5 giây " });
  assert.equal(c.title, "Lan gửi góp ý: Nút lưu chậm");
  assert.equal(c.message, "Bấm lưu mất 5 giây");
  assert.equal(feedbackNotifyContent({ senderName: "", title: "x" }).title, "Người dùng gửi góp ý: x");
  assert.ok(feedbackNotifyContent({ senderName: "A", title: "y".repeat(400) }).title.length <= 255);
  assert.equal(feedbackInboxHref("abc"), "/feedback?tab=inbox&selected=abc");
});

test("OGS-265 AC4: space giữ góp ý cũ gồm QMSDEV", () => {
  assert.deepEqual(legacyFeedbackSpaceKeys("QMSDEV"), ["QMSDEV"]);
  assert.deepEqual(legacyFeedbackSpaceKeys("ogs"), ["OGS", "QMSDEV"]);
});
