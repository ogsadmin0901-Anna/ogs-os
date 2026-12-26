import { test } from "node:test";
import assert from "node:assert/strict";
import { showConnectedApps } from "./connected-apps-visibility";

test("AC5: CEO luôn thấy thẻ Ứng dụng đã kết nối, kể cả chưa có kết nối", () => {
  assert.equal(showConnectedApps(true, 0), true);
  assert.equal(showConnectedApps(true, 2), true);
});

test("AC5: nhân viên chỉ thấy khi đang có kết nối", () => {
  assert.equal(showConnectedApps(false, 0), false);
  assert.equal(showConnectedApps(false, 1), true);
});
