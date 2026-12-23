// node:test — chạy: npx tsx --test src/lib/google/os-push-model.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BUSY_TITLE,
  OVERWRITE_NOTE,
  desiredEvent,
  isOsPushedEvent,
  planPush,
  uniqueRefs,
  type LivePushSource,
  type PushLink,
  type TaskPushSource,
} from "@/lib/google/os-push-model";

const URL = "https://os.ogs.vn/spaces/s1/work-items/w1";

const TASK: TaskPushSource = {
  kind: "work_item",
  id: "w1",
  title: "Gửi báo giá",
  status: "TODO",
  assigneeId: "u1",
  deadline: new Date("2026-12-24T00:00:00.000Z"),
  deadlineAt: null,
  active: true,
  hidden: false,
  url: URL,
};

const LIVE: LivePushSource = {
  kind: "live_shift",
  id: "b1",
  title: "Live Shopee tối",
  userId: "u2",
  startAt: new Date("2026-12-24T12:00:00.000Z"),
  endAt: new Date("2026-12-24T14:00:00.000Z"),
  isLiveShift: true,
  hasMeet: false,
  hidden: false,
  url: "https://os.ogs.vn/calendar?date=2026-12-24",
};

test("việc chỉ có ngày → sự kiện cả ngày trên lịch PIC, mô tả có link + dòng ghi đè", () => {
  const event = desiredEvent(TASK);
  assert.ok(event);
  assert.equal(event.ownerId, "u1");
  assert.equal(event.body.summary, "Gửi báo giá");
  assert.deepEqual(event.body.start, { date: "2026-12-24" });
  assert.deepEqual(event.body.end, { date: "2026-12-25" });
  assert.equal(event.body.transparency, "transparent");
  assert.equal(event.body.description, `Mở trên Ogs OS: ${URL}\n\n${OVERWRITE_NOTE}`);
  assert.deepEqual(event.body.extendedProperties, { private: { ogsPush: "1", ogsKind: "work_item", ogsId: "w1" } });
});

test("việc có giờ hạn → sự kiện 30 phút kết thúc đúng giờ hạn (giờ VN)", () => {
  const event = desiredEvent({ ...TASK, deadlineAt: new Date("2026-12-24T09:00:00.000Z") });
  assert.ok(event);
  assert.deepEqual(event.body.start, { dateTime: "2026-12-24T08:30:00.000Z", timeZone: "Asia/Ho_Chi_Minh" });
  assert.deepEqual(event.body.end, { dateTime: "2026-12-24T09:00:00.000Z", timeZone: "Asia/Ho_Chi_Minh" });
  assert.equal(event.body.transparency, undefined);
});

test("việc Riêng tư / có Mức bảo mật → \"Bận (OS)\", mô tả chỉ còn link", () => {
  const event = desiredEvent({ ...TASK, hidden: true });
  assert.ok(event);
  assert.equal(event.body.summary, BUSY_TITLE);
  assert.equal(event.body.description, URL);
  assert.ok(!JSON.stringify(event.body).includes("Gửi báo giá"));
});

test("không cần sự kiện: Xong, Huỷ, bỏ hạn, không PIC, chưa vào làm, đã xoá", () => {
  assert.equal(desiredEvent({ ...TASK, status: "DONE" }), null);
  assert.equal(desiredEvent({ ...TASK, status: "CANCELLED" }), null);
  assert.equal(desiredEvent({ ...TASK, deadline: null }), null);
  assert.equal(desiredEvent({ ...TASK, assigneeId: null }), null);
  assert.equal(desiredEvent({ ...TASK, active: false }), null);
  assert.equal(desiredEvent(null), null);
  // Mở lại (chưa xong) còn hạn → cần sự kiện lại.
  assert.ok(desiredEvent({ ...TASK, status: "IN_PROGRESS" }));
});

test("việc con có hạn → sự kiện trên lịch người làm việc con", () => {
  const event = desiredEvent({ ...TASK, kind: "subtask", id: "st1", assigneeId: "u9" });
  assert.equal(event?.ownerId, "u9");
  assert.deepEqual(event?.body.extendedProperties, { private: { ogsPush: "1", ogsKind: "subtask", ogsId: "st1" } });
});

test("ca Live → đúng giờ ca trên lịch người làm; đã có Meet / bỏ Live → không đẩy thêm", () => {
  const event = desiredEvent(LIVE);
  assert.ok(event);
  assert.equal(event.ownerId, "u2");
  assert.deepEqual(event.body.start, { dateTime: "2026-12-24T12:00:00.000Z", timeZone: "Asia/Ho_Chi_Minh" });
  assert.deepEqual(event.body.end, { dateTime: "2026-12-24T14:00:00.000Z", timeZone: "Asia/Ho_Chi_Minh" });
  assert.equal(desiredEvent({ ...LIVE, hasMeet: true }), null);
  assert.equal(desiredEvent({ ...LIVE, isLiveShift: false }), null);
  assert.equal(desiredEvent({ ...LIVE, hidden: true })?.body.summary, BUSY_TITLE);
});

const link = (ownerId: string, hash = "h1"): PushLink => ({ id: `l-${ownerId}`, ownerId, eventId: `e-${ownerId}`, hash });
const desired = (ownerId: string) => ({ ownerId, body: {} });
const ALL = new Set(["u1", "u2"]);

test("planPush: chưa có liên kết → tạo; nội dung giống → không làm gì; khác → ghi đè", () => {
  assert.deepEqual(planPush({ desired: desired("u1"), hash: "h1", links: [], connected: ALL }), [{ type: "create", ownerId: "u1" }]);
  assert.deepEqual(planPush({ desired: desired("u1"), hash: "h1", links: [link("u1")], connected: ALL }), []);
  assert.deepEqual(planPush({ desired: desired("u1"), hash: "h2", links: [link("u1")], connected: ALL }), [{ type: "update", link: link("u1") }]);
});

test("planPush: đổi PIC → xoá ở lịch người cũ, tạo ở lịch người mới; không cần nữa → xoá", () => {
  assert.deepEqual(planPush({ desired: desired("u2"), hash: "h1", links: [link("u1")], connected: ALL }), [
    { type: "delete", link: link("u1") },
    { type: "create", ownerId: "u2" },
  ]);
  assert.deepEqual(planPush({ desired: null, hash: null, links: [link("u1")], connected: ALL }), [{ type: "delete", link: link("u1") }]);
});

test("planPush: người chưa / đã ngắt kết nối → không tạo, không sửa, không xoá lịch của họ", () => {
  const onlyU2 = new Set(["u2"]);
  assert.deepEqual(planPush({ desired: desired("u1"), hash: "h1", links: [], connected: onlyU2 }), []);
  assert.deepEqual(planPush({ desired: desired("u1"), hash: "h2", links: [link("u1")], connected: onlyU2 }), []);
  // PIC cũ đã ngắt kết nối: giữ sự kiện cũ, vẫn tạo ở lịch PIC mới.
  assert.deepEqual(planPush({ desired: desired("u2"), hash: "h1", links: [link("u1")], connected: onlyU2 }), [{ type: "create", ownerId: "u2" }]);
});

test("planPush: bước tự rà lại của 1 người chỉ đụng lịch người đó", () => {
  assert.deepEqual(planPush({ desired: desired("u2"), hash: "h1", links: [link("u1")], connected: ALL, onlyOwner: "u1" }), [
    { type: "delete", link: link("u1") },
  ]);
  assert.deepEqual(planPush({ desired: desired("u2"), hash: "h1", links: [link("u1")], connected: ALL, onlyOwner: "u2" }), [
    { type: "create", ownerId: "u2" },
  ]);
});

test("uniqueRefs bỏ trùng + loại lạ; isOsPushedEvent chỉ nhận dấu OS", () => {
  assert.deepEqual(
    uniqueRefs([
      { kind: "work_item", id: "a" },
      { kind: "work_item", id: "a" },
      { kind: "subtask", id: "a" },
      { kind: "x" as never, id: "b" },
      { kind: "live_shift", id: "" },
    ]),
    [
      { kind: "work_item", id: "a" },
      { kind: "subtask", id: "a" },
    ],
  );
  assert.equal(isOsPushedEvent({ extendedProperties: { private: { ogsPush: "1" } } }), true);
  assert.equal(isOsPushedEvent({ extendedProperties: { shared: { ogsPush: "1" } } }), false);
  assert.equal(isOsPushedEvent({ id: "x" }), false);
  assert.equal(isOsPushedEvent(null), false);
});
