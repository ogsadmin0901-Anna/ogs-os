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
  feedbackRejectReason,
  feedbackReplyNotifyContent,
  feedbackReplyRecipients,
  feedbackStatusNotifyContent,
  feedbackThreadImages,
  feedbackThreadSyncEvent,
  needsRejectReason,
  FEEDBACK_REJECT_REASON_MAX,
  FEEDBACK_REJECT_REASON_REQUIRED,
  FEEDBACK_REJECT_REASON_TOO_LONG,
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

// ---------- OGS-326: luồng trả lời góp ý ----------

test("OGS-326 AC3: chuyển Không làm phải có lý do (trống / khoảng trắng / không phải chữ → lỗi), lý do được cắt khoảng trắng", () => {
  assert.throws(() => feedbackRejectReason(""), { message: FEEDBACK_REJECT_REASON_REQUIRED });
  assert.throws(() => feedbackRejectReason("   \n "), { message: FEEDBACK_REJECT_REASON_REQUIRED });
  assert.throws(() => feedbackRejectReason(undefined), { message: FEEDBACK_REJECT_REASON_REQUIRED });
  assert.throws(() => feedbackRejectReason(42), { message: FEEDBACK_REJECT_REASON_REQUIRED });
  assert.throws(() => feedbackRejectReason("x".repeat(FEEDBACK_REJECT_REASON_MAX + 1)), { message: FEEDBACK_REJECT_REASON_TOO_LONG });
  assert.equal(feedbackRejectReason("  Đã có ở trang Báo cáo  "), "Đã có ở trang Báo cáo");
});

test("OGS-326: chỉ đòi lý do khi CHUYỂN sang Không làm", () => {
  assert.equal(needsRejectReason("NEW", "REJECTED"), true);
  assert.equal(needsRejectReason("APPROVED", "REJECTED"), true);
  assert.equal(needsRejectReason("REJECTED", "REJECTED"), false);
  assert.equal(needsRejectReason("REJECTED", undefined), false);
  assert.equal(needsRejectReason("NEW", "APPROVED"), false);
});

test("OGS-326 AC5: việc liên kết Hoàn thành ghi 'done' đúng 1 lần; mở lại sau done ghi 'reopened'; còn lại không ghi", () => {
  assert.equal(feedbackThreadSyncEvent("done", null), "done");
  assert.equal(feedbackThreadSyncEvent("done", "approved"), "done");
  assert.equal(feedbackThreadSyncEvent("done", "reopened"), "done");
  // Cùng 1 lần Hoàn thành gọi lặp (web + đồng bộ…) → không ghi / báo thêm.
  assert.equal(feedbackThreadSyncEvent("done", "done"), null);
  assert.equal(feedbackThreadSyncEvent("in_progress", "done"), "reopened");
  assert.equal(feedbackThreadSyncEvent("in_progress", "approved"), null);
  assert.equal(feedbackThreadSyncEvent("in_progress", null), null);
  assert.equal(feedbackThreadSyncEvent("rejected", "done"), null);
  assert.equal(feedbackThreadSyncEvent("new", null), null);
});

test("OGS-326 AC1/AC2: người nhận thông báo trả lời — Quản trị trả lời → người gửi; người gửi trả lời → mọi CEO/Admin trừ chính mình", () => {
  assert.deepEqual(feedbackReplyRecipients({ authorId: "anna", senderId: "thu", adminIds: ["anna", "ceo"] }), ["thu"]);
  assert.deepEqual(feedbackReplyRecipients({ authorId: "thu", senderId: "thu", adminIds: ["anna", "ceo", "anna"] }), ["anna", "ceo"]);
  // CEO tự gửi góp ý rồi trả lời trong luồng của mình → báo các CEO/Admin khác, không báo chính mình.
  assert.deepEqual(feedbackReplyRecipients({ authorId: "ceo", senderId: "ceo", adminIds: ["anna", "ceo"] }), ["anna"]);
});

test("OGS-326: nội dung thông báo trả lời / đổi trạng thái", () => {
  assert.deepEqual(feedbackReplyNotifyContent({ authorName: "Anna", title: "Trang 2", bodyText: "Đã xem, sẽ làm tuần sau", hasImages: false }), {
    title: "Anna trả lời góp ý: Trang 2",
    message: "Đã xem, sẽ làm tuần sau",
  });
  assert.equal(feedbackReplyNotifyContent({ authorName: null, title: "Trang 2", bodyText: " ", hasImages: true }).message, "Đã gửi ảnh");
  assert.deepEqual(feedbackStatusNotifyContent({ event: "rejected", title: "Trang 2", reason: "Đã có sẵn" }), {
    title: "Góp ý “Trang 2” không làm: Đã có sẵn",
    message: "Đã có sẵn",
  });
  assert.equal(feedbackStatusNotifyContent({ event: "approved", title: "Trang 2", taskCode: "TASK-0378" }).title, "Góp ý “Trang 2”: Đã nhận, đang làm — TASK-0378");
  assert.equal(feedbackStatusNotifyContent({ event: "done", title: "Trang 2", taskCode: "TASK-0378" }).title, "Góp ý “Trang 2”: Đã xong — TASK-0378");
  assert.equal(feedbackStatusNotifyContent({ event: "done", title: "Trang 2", taskCode: null }).title, "Góp ý “Trang 2”: Đã xong");
  assert.ok(feedbackStatusNotifyContent({ event: "rejected", title: "x".repeat(300), reason: "y" }).title.length <= 255);
});

test("OGS-326: ảnh đính lấy từ HTML trả lời (không trùng)", () => {
  const html = '<p>Xem ảnh</p><img src="https://r2.example/feedback/u/1-a.png" alt=""><p><img alt="" src=\'https://r2.example/feedback/u/2-b.png\'></p><img src="https://r2.example/feedback/u/1-a.png">';
  assert.deepEqual(feedbackThreadImages(html), ["https://r2.example/feedback/u/1-a.png", "https://r2.example/feedback/u/2-b.png"]);
  assert.deepEqual(feedbackThreadImages("<p>chỉ chữ</p>"), []);
});
