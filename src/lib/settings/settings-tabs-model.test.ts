import { test } from "node:test";
import assert from "node:assert/strict";
import { allowedSettingsTabs, resolveSettingsTab, settingsTabHref } from "./settings-tabs-model";

const both = { canManageMenus: true, isAdmin: true };
const menuOnly = { canManageMenus: true, isAdmin: false };
const adminOnly = { canManageMenus: false, isAdmin: true };
const none = { canManageMenus: false, isAdmin: false };

test("đủ 2 quyền: thấy 3 tab Left Menu + Giao diện + Dự án, mở đúng tab xin", () => {
  assert.deepEqual(allowedSettingsTabs(both).map((t) => [t.key, t.label]), [["menu", "Left Menu"], ["appearance", "Giao diện"], ["projects", "Dự án"]]);
  assert.equal(resolveSettingsTab("projects", both), "projects");
  assert.equal(resolveSettingsTab("menu", both), "menu");
  assert.equal(resolveSettingsTab("appearance", both), "appearance");
  assert.equal(resolveSettingsTab(undefined, both), "menu");
  assert.equal(resolveSettingsTab("lạ", both), "menu");
  assert.equal(resolveSettingsTab(["appearance", "menu"], both), "appearance");
});

test("chỉ có menus.manage: chỉ tab Left Menu; xin ?tab=appearance → mở Left Menu", () => {
  assert.deepEqual(allowedSettingsTabs(menuOnly).map((t) => t.key), ["menu"]);
  assert.equal(resolveSettingsTab("appearance", menuOnly), "menu");
  assert.equal(resolveSettingsTab("projects", menuOnly), "menu");
});

test("chỉ là admin (không có menus.manage): tab Giao diện + Dự án", () => {
  assert.deepEqual(allowedSettingsTabs(adminOnly).map((t) => t.key), ["appearance", "projects"]);
  assert.equal(resolveSettingsTab("menu", adminOnly), "appearance");
  assert.equal(resolveSettingsTab(undefined, adminOnly), "appearance");
});

test("không quyền nào: không tab → null (trang chặn)", () => {
  assert.deepEqual(allowedSettingsTabs(none), []);
  assert.equal(resolveSettingsTab("menu", none), null);
});

test("link tab", () => {
  assert.equal(settingsTabHref("menu"), "/settings?tab=menu");
  assert.equal(settingsTabHref("appearance"), "/settings?tab=appearance");
});
