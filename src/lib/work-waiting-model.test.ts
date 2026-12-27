import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CLEARED_WAITING,
  WAITING_MSG,
  followUpNotification,
  followUpRecipients,
  followUpSendFrom,
  followUpShort,
  followUpTone,
  hasWaiting,
  isWaitingEntry,
  waitingGroupOf,
  waitingHistory,
  waitingInputOf,
  waitingInputSchema,
  waitingOfRow,
  waitingWriteData,
  type WaitingColumns,
  type WorkWaiting,
} from "./work-waiting-model";

// OGS-311 — luật "Đang chờ": kiểm dữ liệu, chia nhóm Follow-up / Chờ người khác, màu ngày, lịch sử, thông báo.

const TODAY = "2026-12-27";
const w = (over: Partial<WorkWaiting> = {}): WorkWaiting => ({ userId: null, name: "PMAX", what: null, followUpDate: null, ...over });
const day = (ymd: string) => new Date(`${ymd}T00:00:00.000Z`);
const cols = (over: Partial<WaitingColumns> = {}): WaitingColumns => ({
  waitingForUserId: null,
  waitingForName: null,
  waitingWhat: null,
  waitingFollowUpDate: null,
  ...over,
});

test("hasWaiting: có ít nhất 1 ô là đang chờ", () => {
  assert.equal(hasWaiting(null), false);
  assert.equal(hasWaiting(w({ name: null })), false);
  assert.equal(hasWaiting(w({ name: null, what: "Báo giá" })), true);
  assert.equal(hasWaiting(w({ name: null, followUpDate: TODAY })), true);
  assert.equal(hasWaiting(w()), true);
});

test("AC2 / spec mục 12: ngày follow-up ≤ hôm nay → Follow-up (xét trước nhóm chờ); chưa tới / không ngày → Chờ người khác", () => {
  assert.equal(waitingGroupOf({ status: "TODO", waiting: w({ followUpDate: TODAY }) }, TODAY), "followUp");
  assert.equal(waitingGroupOf({ status: "IN_PROGRESS", waiting: w({ followUpDate: "2026-12-20" }) }, TODAY), "followUp");
  assert.equal(waitingGroupOf({ status: "TODO", waiting: w({ followUpDate: "2026-12-28" }) }, TODAY), "waiting");
  assert.equal(waitingGroupOf({ status: "TODO", waiting: w() }, TODAY), "waiting");
  // Việc đã đóng / không chờ → không vào nhóm nào.
  assert.equal(waitingGroupOf({ status: "DONE", waiting: w({ followUpDate: TODAY }) }, TODAY), null);
  assert.equal(waitingGroupOf({ status: "CANCELLED", waiting: w() }, TODAY), null);
  assert.equal(waitingGroupOf({ status: "TODO", waiting: null }, TODAY), null);
  assert.equal(isWaitingEntry({ status: "TODO", waiting: w() }), true);
  assert.equal(isWaitingEntry({ status: "DONE", waiting: w() }), false);
});

test("AC3: màu ngày follow-up — quá ngày (cảnh báo) · hôm nay · sắp tới · không ngày; ngày ngắn dd/mm", () => {
  assert.equal(followUpTone(w({ followUpDate: "2026-12-26" }), TODAY), "overdue");
  assert.equal(followUpTone(w({ followUpDate: TODAY }), TODAY), "today");
  assert.equal(followUpTone(w({ followUpDate: "2027-01-02" }), TODAY), "upcoming");
  assert.equal(followUpTone(w(), TODAY), "none");
  assert.equal(followUpShort("2026-12-30", TODAY), "30/12");
  assert.equal(followUpShort("2027-01-02", TODAY), "02/01/2027");
});

test("AC7: Chờ gì > 200 ký tự / tên > 100 ký tự / ngày sai → lỗi; ô trống → null, gộp khoảng trắng", () => {
  const ok = waitingInputSchema.parse({ userId: "", name: "  Anh  Bình ", what: " ", followUpDate: "" });
  assert.deepEqual(ok, { userId: null, name: "Anh Bình", what: null, followUpDate: null });
  const what200 = "a".repeat(200);
  assert.equal(waitingInputSchema.parse({ what: what200 }).what, what200);
  const long = waitingInputSchema.safeParse({ what: "a".repeat(201) });
  assert.equal(long.success, false);
  assert.equal(long.error?.issues[0]?.message, WAITING_MSG.whatTooLong);
  const huge = waitingInputSchema.safeParse({ what: "a".repeat(5000) });
  assert.equal(huge.error?.issues[0]?.message, WAITING_MSG.whatTooLong);
  assert.equal(waitingInputSchema.safeParse({ name: "b".repeat(101) }).error?.issues[0]?.message, WAITING_MSG.nameTooLong);
  assert.equal(waitingInputSchema.safeParse({ followUpDate: "27/12/2026" }).error?.issues[0]?.message, WAITING_MSG.dateInvalid);
  assert.deepEqual(waitingInputOf({ userId: null, name: " ", what: "x", followUpDate: "" }), { userId: null, name: null, what: "x", followUpDate: null });
});

test("waitingWriteData: người trong OS → id + chép tên; gõ tay → chỉ tên; đổi ngày → cờ đã báo về trống", () => {
  const value = waitingInputSchema.parse({ userId: "u1", name: "gõ lại", what: "Duyệt HĐ", followUpDate: "2026-12-30" });
  const inOs = waitingWriteData(cols(), value, { id: "u1", name: "Lan" });
  assert.equal(inOs.waitingForUserId, "u1");
  assert.equal(inOs.waitingForName, "Lan");
  assert.equal(inOs.waitingFollowUpDate?.toISOString(), "2026-12-30T00:00:00.000Z");
  assert.equal(inOs.waitingNotifiedAt, null);
  const typed = waitingWriteData(cols({ waitingFollowUpDate: day("2026-12-30") }), waitingInputSchema.parse({ name: "PMAX", followUpDate: "2026-12-30" }), null);
  assert.equal(typed.waitingForUserId, null);
  assert.equal(typed.waitingForName, "PMAX");
  // Ngày không đổi → không đụng cờ đã báo (không báo lại).
  assert.equal("waitingNotifiedAt" in typed, false);
  // Dời ngày → báo lại vào ngày mới.
  const moved = waitingWriteData(cols({ waitingFollowUpDate: day("2026-12-30") }), waitingInputSchema.parse({ name: "PMAX", followUpDate: "2027-01-03" }), null);
  assert.equal(moved.waitingNotifiedAt, null);
  assert.deepEqual(CLEARED_WAITING, { waitingForUserId: null, waitingForName: null, waitingWhat: null, waitingFollowUpDate: null, waitingNotifiedAt: null });
});

test("waitingOfRow: tên người trong OS hiện tại thắng tên đã lưu; người bị xoá → tên đã lưu; trống → null", () => {
  const row = { waitingForUserId: "u1", waitingForName: "Lan cũ", waitingWhat: null, waitingFollowUpDate: day("2026-12-27") };
  assert.deepEqual(waitingOfRow({ ...row, waitingForUser: { name: "Lan" } }), { userId: "u1", name: "Lan", what: null, followUpDate: "2026-12-27" });
  assert.deepEqual(waitingOfRow({ ...row, waitingForUserId: null, waitingForUser: null }), { userId: null, name: "Lan cũ", what: null, followUpDate: "2026-12-27" });
  assert.equal(waitingOfRow(cols()), null);
  assert.equal(waitingOfRow({}), null);
  // Qua JSON (chuỗi ISO) vẫn đọc được ngày.
  assert.equal(waitingOfRow({ waitingFollowUpDate: "2026-12-27T00:00:00.000Z" })?.followUpDate, "2026-12-27");
});

test("AC4: lịch sử ghi đúng ô đã đổi — Đã nhận ghi cả 3 ô về trống; không đổi → không ghi", () => {
  const before = cols({ waitingForUserId: "u1", waitingForName: "Lan", waitingWhat: "Duyệt HĐ", waitingFollowUpDate: day("2026-12-27") });
  assert.deepEqual(waitingHistory(before, cols()), [
    { field: "waitingFor", oldValue: "Lan", newValue: null },
    { field: "waitingWhat", oldValue: "Duyệt HĐ", newValue: null },
    { field: "waitingFollowUpDate", oldValue: "27/12/2026", newValue: null },
  ]);
  assert.deepEqual(waitingHistory(before, before), []);
  assert.deepEqual(waitingHistory(before, { ...before, waitingFollowUpDate: day("2027-01-05") }), [
    { field: "waitingFollowUpDate", oldValue: "27/12/2026", newValue: "05/01/2027" },
  ]);
  assert.deepEqual(waitingHistory(cols(), cols({ waitingForName: "PMAX" })), [{ field: "waitingFor", oldValue: null, newValue: "PMAX" }]);
});

test("AC2: thông báo từ 09:00 giờ VN ngày follow-up, người tạo + người làm bỏ trùng", () => {
  assert.equal(followUpSendFrom("2026-12-27").toISOString(), "2026-12-27T02:00:00.000Z");
  assert.deepEqual(followUpRecipients("u1", "u2"), ["u1", "u2"]);
  assert.deepEqual(followUpRecipients("u1", "u1"), ["u1"]);
  assert.deepEqual(followUpRecipients(null, "u2"), ["u2"]);
  assert.deepEqual(followUpRecipients(null, null), []);
  assert.deepEqual(followUpNotification({ code: "TASK-0012", title: "Hợp đồng PMAX", waitingName: "PMAX", what: "ký phụ lục" }), {
    title: "Follow-up TASK-0012",
    message: "Đang chờ PMAX: ký phụ lục — Hợp đồng PMAX",
  });
  assert.equal(followUpNotification({ code: "T", title: "X", waitingName: null, what: null }).message, "Đang chờ — X");
});

test("loại thông báo follow-up khớp bảng nhóm thông báo (nhóm due, có đẩy lên điện thoại)", async () => {
  const { WAITING_FOLLOW_UP_TYPE, notificationGroupOf } = await import("@/lib/notifications/notification-model");
  const { isWebPushNotificationType } = await import("@/lib/push/web-push-model");
  const { FOLLOW_UP_NOTIFICATION_TYPE } = await import("./work-waiting-model");
  assert.equal(FOLLOW_UP_NOTIFICATION_TYPE, WAITING_FOLLOW_UP_TYPE);
  assert.equal(notificationGroupOf(FOLLOW_UP_NOTIFICATION_TYPE), "due");
  assert.equal(isWebPushNotificationType(FOLLOW_UP_NOTIFICATION_TYPE), true);
});
