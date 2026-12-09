import { test } from "node:test";
import assert from "node:assert/strict";
import {
  deadlineReminderNotification,
  desiredReminder,
  dueDayOf,
  isInternalAccount,
  planReminderSync,
  progressBucket,
  reminderStatusLabel,
  remindAtForDay,
  shouldSendReminder,
  vnWeekEnd,
  type ExistingReminder,
  type ReminderItemFacts,
} from "./work-reminder-model";

// Giờ VN = UTC+7. "2026-12-10T02:00:00Z" = 09:00 VN ngày 10/12.
const at = (iso: string) => new Date(iso);
const day = (ymd: string) => new Date(`${ymd}T00:00:00.000Z`);

const task = (over: Partial<ReminderItemFacts> = {}): ReminderItemFacts => ({
  isEpic: false,
  status: "TODO",
  inDelivery: true,
  assigneeId: "A",
  deadline: day("2026-12-10"),
  deadlineAt: null,
  deliveryDate: null,
  ...over,
});

test("remindAtForDay: 09:00 GMT+7 = 02:00 UTC cùng ngày", () => {
  assert.equal(remindAtForDay("2026-12-10").toISOString(), "2026-12-10T02:00:00.000Z");
  assert.equal(remindAtForDay("2027-01-01").toISOString(), "2027-01-01T02:00:00.000Z");
  assert.throws(() => remindAtForDay("10/12/2026"));
});

test("dueDayOf: việc theo Hạn (ngày giờ) giờ VN, không thì ô Hạn (ngày); mốc theo Mốc bàn giao", () => {
  // 23:30 VN ngày 10 = 16:30 UTC ngày 10.
  assert.equal(dueDayOf(task({ deadline: day("2026-12-10"), deadlineAt: at("2026-12-10T16:30:00Z") })), "2026-12-10");
  // 01:00 VN ngày 11 = 18:00 UTC ngày 10 → ngày VN là 11.
  assert.equal(dueDayOf(task({ deadline: day("2026-12-11"), deadlineAt: at("2026-12-10T18:00:00Z") })), "2026-12-11");
  assert.equal(dueDayOf(task({ deadlineAt: null, deadline: day("2026-12-12") })), "2026-12-12");
  assert.equal(dueDayOf(task({ deadline: null })), null);
  assert.equal(dueDayOf(task({ isEpic: true, deadline: day("2026-12-01"), deliveryDate: day("2026-12-20") })), "2026-12-20");
  assert.equal(dueDayOf(task({ isEpic: true, deliveryDate: null })), null);
});

test("desiredReminder: PIC nhận lúc 09:00 VN ngày hạn; không hạn / không PIC / đã đóng / ngày đã qua / không được nhận → không nhắc", () => {
  const now = at("2026-12-09T03:00:00Z"); // 10:00 VN ngày 9
  assert.deepEqual(desiredReminder(task(), true, now), { recipientId: "A", remindAt: at("2026-12-10T02:00:00Z") });
  assert.equal(desiredReminder(task({ deadline: null }), true, now), null);
  assert.equal(desiredReminder(task({ assigneeId: null }), true, now), null);
  assert.equal(desiredReminder(task({ status: "DONE" }), true, now), null);
  assert.equal(desiredReminder(task({ status: "CANCELLED" }), true, now), null);
  assert.equal(desiredReminder(task({ inDelivery: false }), true, now), null);
  assert.equal(desiredReminder(task(), false, now), null, "PIC là khách / mất quyền → không tạo nhắc");
  assert.equal(desiredReminder(task({ deadline: day("2026-12-08") }), true, now), null, "ngày đã qua → không tạo");
  // Hạn hôm nay, đã quá 09:00 → vẫn có nhắc (lần quét tới gửi ngay).
  assert.deepEqual(desiredReminder(task({ deadline: day("2026-12-09") }), true, now), { recipientId: "A", remindAt: at("2026-12-09T02:00:00Z") });
  // Bị chặn / Chờ duyệt vẫn là việc còn mở.
  assert.ok(desiredReminder(task({ status: "BLOCKED" }), true, now));
});

const row = (id: string, status: ExistingReminder["status"], remindAt: string, recipientId = "A"): ExistingReminder => ({ id, status, recipientId, remindAt: at(remindAt) });

test("planReminderSync: đổi hạn D → D+1: hủy nhắc D đang chờ, tạo nhắc 09:00 D+1", () => {
  const desired = { recipientId: "A", remindAt: at("2026-12-11T02:00:00Z") };
  assert.deepEqual(planReminderSync(desired, [row("r1", "PENDING", "2026-12-10T02:00:00Z")]), { cancelIds: ["r1"], create: desired });
});

test("planReminderSync: Xong / Hủy (không còn nhắc cần có) → hủy mọi nhắc đang chờ, không tạo", () => {
  assert.deepEqual(planReminderSync(null, [row("r1", "PENDING", "2026-12-10T02:00:00Z"), row("r2", "SENT", "2026-12-08T02:00:00Z")]), {
    cancelIds: ["r1"],
    create: null,
  });
});

test("planReminderSync: đổi PIC A → B: hủy nhắc của A, tạo cho B", () => {
  const desired = { recipientId: "B", remindAt: at("2026-12-10T02:00:00Z") };
  assert.deepEqual(planReminderSync(desired, [row("r1", "PENDING", "2026-12-10T02:00:00Z", "A")]), { cancelIds: ["r1"], create: desired });
});

test("planReminderSync: chống trùng — đã có nhắc chờ / đã gửi cùng người + giờ thì không tạo thêm", () => {
  const desired = { recipientId: "A", remindAt: at("2026-12-10T02:00:00Z") };
  assert.deepEqual(planReminderSync(desired, [row("r1", "PENDING", "2026-12-10T02:00:00Z")]), { cancelIds: [], create: null });
  assert.deepEqual(planReminderSync(desired, [row("r1", "SENT", "2026-12-10T02:00:00Z")]), { cancelIds: [], create: null }, "đã gửi → không gửi lại");
  // Dòng đã hủy không tính → tạo lại được (mở lại việc sau khi Hủy).
  assert.deepEqual(planReminderSync(desired, [row("r1", "CANCELLED", "2026-12-10T02:00:00Z")]), { cancelIds: [], create: desired });
});

test("shouldSendReminder: chỉ gửi khi nhắc còn đúng hạn + PIC + được nhận + việc còn mở", () => {
  const r = { recipientId: "A", remindAt: at("2026-12-10T02:00:00Z") };
  assert.equal(shouldSendReminder(r, task(), true), true);
  assert.equal(shouldSendReminder(r, task({ deadline: day("2026-12-11") }), true), false, "đổi hạn qua đường khác → hủy");
  assert.equal(shouldSendReminder(r, task({ assigneeId: "B" }), true), false, "đổi PIC → hủy");
  assert.equal(shouldSendReminder(r, task({ status: "DONE" }), true), false);
  assert.equal(shouldSendReminder(r, task({ status: "CANCELLED" }), true), false);
  assert.equal(shouldSendReminder(r, task(), false), false, "mất quyền / tài khoản khách lúc gửi → hủy");
  // Không ai mở app ngày 10 → sáng 11 vẫn gửi (ngày hạn không đổi).
  assert.equal(shouldSendReminder(r, task(), true), true);
});

test("isInternalAccount: bỏ tài khoản khoá, bot / hệ thống, tài khoản duyệt app", () => {
  assert.equal(isInternalAccount({ role: "DEV", locked: false, isReview: false }), true);
  assert.equal(isInternalAccount({ role: "ADMIN", locked: false, isReview: false }), true);
  assert.equal(isInternalAccount({ role: "DEV", locked: true, isReview: false }), false);
  assert.equal(isInternalAccount({ role: "SYSTEM", locked: false, isReview: false }), false);
  assert.equal(isInternalAccount({ role: "DEV", locked: false, isReview: true }), false);
});

test("reminderStatusLabel: chưa SENT không bao giờ là Đã gửi", () => {
  assert.equal(reminderStatusLabel("PENDING", null), "Chờ gửi");
  assert.equal(reminderStatusLabel("PENDING", true), "Chờ gửi");
  assert.equal(reminderStatusLabel("CANCELLED", true), "Đã hủy");
  assert.equal(reminderStatusLabel("SENT", false), "Đã gửi · Chưa đọc");
  assert.equal(reminderStatusLabel("SENT", true), "Đã gửi · Đã đọc");
});

test("deadlineReminderNotification: tiêu đề có ngày hạn dd/MM + mã việc / tên mốc", () => {
  assert.deepEqual(deadlineReminderNotification({ isEpic: false, code: "TASK-0012", title: "Gửi báo giá", dueDay: "2026-12-10" }), {
    title: "Đến hạn 10/12: Việc TASK-0012",
    message: "Gửi báo giá",
  });
  assert.equal(deadlineReminderNotification({ isEpic: true, code: "TASK-1", title: "Go-live", dueDay: "2027-01-05" }).title, "Đến hạn 05/01: Mốc Go-live");
});

test("vnWeekEnd: tuần Thứ 2 → Chủ nhật", () => {
  assert.equal(vnWeekEnd("2026-12-09"), "2026-12-13"); // T4 → CN 13/12
  assert.equal(vnWeekEnd("2026-12-07"), "2026-12-13"); // T2
  assert.equal(vnWeekEnd("2026-12-13"), "2026-12-13"); // CN là ngày cuối tuần
  assert.equal(vnWeekEnd("2026-12-14"), "2026-12-20");
});

test("progressBucket: chia nhóm theo giờ VN", () => {
  const now = at("2026-12-09T02:00:00Z"); // 09:00 VN thứ 4, 09/12
  // AC7: hạn 23:30 VN hôm nay (16:30 UTC) → Hôm nay, không sang ngày mai.
  assert.equal(progressBucket(at("2026-12-09T16:30:00Z"), now), "today");
  // 00:30 VN ngày 10 (17:30 UTC ngày 9) → Tuần này.
  assert.equal(progressBucket(at("2026-12-09T17:30:00Z"), now), "week");
  assert.equal(progressBucket(at("2026-12-13T16:59:00Z"), now), "week", "23:59 VN Chủ nhật vẫn là tuần này");
  assert.equal(progressBucket(at("2026-12-13T17:00:00Z"), now), null, "00:00 VN T2 tuần sau → ngoài");
  assert.equal(progressBucket(at("2026-12-09T01:00:00Z"), now), "overdue", "08:00 VN hôm nay đã qua");
  assert.equal(progressBucket(at("2026-12-01T00:00:00Z"), now), "overdue");
  assert.equal(progressBucket(null, now), null);
  // Server chạy UTC: 23:00 VN ngày 9 = 16:00 UTC → "hôm nay" vẫn là 09/12.
  assert.equal(progressBucket(at("2026-12-09T16:50:00Z"), at("2026-12-09T16:00:00Z")), "today");
});
