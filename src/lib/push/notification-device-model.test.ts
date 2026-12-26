import { test } from "node:test";
import assert from "node:assert/strict";
import {
  canEnableDevice,
  desktopOn,
  deviceSupportsNotifications,
  notificationCardView,
  notificationDeviceStatus,
  type NotificationCardFacts,
  type NotificationDeviceFacts,
} from "./notification-device-model";

const base: NotificationDeviceFacts = {
  ready: true,
  configured: true,
  ios: false,
  standalone: false,
  hasPush: true,
  permission: "granted",
  subscribed: true,
  desktopEnabled: true,
};

test("chưa đọc xong máy → đang tải (không nhảy giao diện)", () => {
  assert.equal(notificationDeviceStatus({ ...base, ready: false }), "loading");
});

test("AC2: iPhone Safari chưa cài lên màn hình chính → cần cài, kể cả khi máy chủ chưa có khoá", () => {
  const ios = { ...base, ios: true, standalone: false, hasPush: false, permission: "unsupported" as const, subscribed: false };
  assert.equal(notificationDeviceStatus(ios), "needInstall");
  assert.equal(notificationDeviceStatus({ ...ios, configured: false }), "needInstall");
  assert.equal(notificationDeviceStatus({ ...base, ios: true, standalone: true }), "on");
});

test("AC3: đã bật → on; máy chủ chưa có khoá → notConfigured", () => {
  assert.equal(notificationDeviceStatus(base), "on");
  assert.equal(notificationDeviceStatus({ ...base, configured: false }), "notConfigured");
  assert.equal(notificationDeviceStatus({ ...base, configured: false, subscribed: false }), "notConfigured");
});

test("trình duyệt chặn → blocked; không hỗ trợ gì → unsupported", () => {
  assert.equal(notificationDeviceStatus({ ...base, permission: "denied" }), "blocked");
  assert.equal(notificationDeviceStatus({ ...base, configured: false, permission: "denied" }), "blocked");
  assert.equal(notificationDeviceStatus({ ...base, permission: "unsupported", hasPush: false }), "unsupported");
});

test("chưa bật: chưa cho phép / công tắc chung tắt / chưa đăng ký push", () => {
  assert.equal(notificationDeviceStatus({ ...base, permission: "default", subscribed: false }), "off");
  assert.equal(notificationDeviceStatus({ ...base, desktopEnabled: false }), "off");
  assert.equal(notificationDeviceStatus({ ...base, subscribed: false }), "off");
  // Trình duyệt không có Web Push: popup bật là đủ.
  assert.equal(notificationDeviceStatus({ ...base, hasPush: false, subscribed: false }), "on");
});

test("nút Bật: khi chưa bật; máy chủ chưa có khoá thì chỉ khi popup trình duyệt chưa bật", () => {
  assert.equal(canEnableDevice("off", base), true);
  assert.equal(canEnableDevice("on", base), false);
  assert.equal(canEnableDevice("notConfigured", base), false);
  assert.equal(canEnableDevice("notConfigured", { permission: "default", desktopEnabled: true }), true);
  assert.equal(canEnableDevice("notConfigured", { permission: "unsupported", desktopEnabled: true }), false);
  assert.equal(canEnableDevice("needInstall", base), false);
  assert.equal(canEnableDevice("blocked", base), false);
  assert.equal(desktopOn({ permission: "granted", desktopEnabled: false }), false);
});

// ---- OGS-298: thẻ hiện gì theo máy × hỗ trợ × khoá VAPID × CEO ----

const iphoneSafari: NotificationCardFacts = {
  ready: true,
  configured: true,
  mobile: true,
  ios: true,
  standalone: false,
  hasPush: false,
  permission: "unsupported",
  isCeo: false,
};
const iphoneInstalled: NotificationCardFacts = { ...iphoneSafari, standalone: true, hasPush: true, permission: "default" };
const android: NotificationCardFacts = { ...iphoneSafari, ios: false, hasPush: true, permission: "default" };
const androidNoPush: NotificationCardFacts = { ...android, hasPush: false, permission: "unsupported" };
const desktop: NotificationCardFacts = { ...android, mobile: false };
const desktopNoPush: NotificationCardFacts = { ...desktop, hasPush: false, permission: "granted" };
const desktopNone: NotificationCardFacts = { ...desktop, hasPush: false, permission: "unsupported" };

const views = (f: NotificationCardFacts) =>
  [true, false].flatMap((configured) => [true, false].map((isCeo) => notificationCardView({ ...f, configured, isCeo })));

test("chưa đọc xong máy → loading với mọi vai", () => {
  assert.equal(notificationCardView({ ...desktop, ready: false }), "loading");
  assert.equal(notificationCardView({ ...desktop, ready: false, isCeo: true, configured: false }), "loading");
});

// Thứ tự kết quả của views(): [có VAPID + CEO, có VAPID + nhân viên, chưa VAPID + CEO, chưa VAPID + nhân viên].
test("AC4: có VAPID + trình duyệt hỗ trợ → đủ khối; AC1/AC2: chưa VAPID → CEO dòng VAPID, nhân viên chỉ danh sách", () => {
  for (const f of [desktop, desktopNoPush, android, iphoneInstalled]) {
    assert.deepEqual(views(f), ["full", "full", "vapidHint", "listOnly"]);
  }
});

test("AC3: điện thoại không hỗ trợ (Safari iPhone chưa cài, Android không có Web Push) → dòng cài khi có VAPID", () => {
  assert.deepEqual(views(iphoneSafari), ["installHint", "installHint", "vapidHint", "listOnly"]);
  assert.deepEqual(views(androidNoPush), ["installHint", "installHint", "vapidHint", "listOnly"]);
  // Safari iPhone lộ Notification / PushManager khi chưa cài (bản lạ) vẫn phải cài mới nhận được.
  assert.equal(notificationCardView({ ...iphoneSafari, hasPush: true, permission: "default" }), "installHint");
});

test("máy tính không hỗ trợ → không hiện gì thêm (chỉ CEO thấy dòng VAPID khi chưa có khoá)", () => {
  assert.deepEqual(views(desktopNone), ["listOnly", "listOnly", "vapidHint", "listOnly"]);
});

test("iPhone đã cài lên Màn hình chính mà không có Web Push (iOS cũ) → không chỉ đi cài nữa", () => {
  assert.deepEqual(views({ ...iphoneSafari, standalone: true }), ["listOnly", "listOnly", "vapidHint", "listOnly"]);
});

test("trình duyệt chặn thông báo vẫn là máy hỗ trợ → đủ khối để xem cách mở lại", () => {
  assert.equal(notificationCardView({ ...desktop, permission: "denied" }), "full");
  assert.equal(notificationCardView({ ...android, permission: "denied" }), "full");
  assert.equal(deviceSupportsNotifications(desktopNone), false);
  assert.equal(deviceSupportsNotifications(desktopNoPush), true);
});
