import { test } from "node:test";
import assert from "node:assert/strict";
import { canEnableDevice, desktopOn, notificationDeviceStatus, type NotificationDeviceFacts } from "./notification-device-model";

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
