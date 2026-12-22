import { test } from "node:test";
import assert from "node:assert/strict";
import { parseDataHubTab, visibleDataHubTabs } from "./data-hub-types";

// OGS-183: trang Hệ thống có 3 tab — Điều khiển Agent, Từ điển KPI, Quyền theo vai trò (chỉ người có quyền xem bảng quyền).

test("parseDataHubTab: agents / kpi / roles; giá trị lạ → agents", () => {
  assert.equal(parseDataHubTab("roles"), "roles");
  assert.equal(parseDataHubTab(["kpi", "roles"]), "kpi");
  assert.equal(parseDataHubTab("import"), "import");
  assert.equal(parseDataHubTab("module-map"), "agents");
  assert.equal(parseDataHubTab(undefined), "agents");
});

test("visibleDataHubTabs: tab Quyền theo vai trò chỉ khi có quyền", () => {
  // OGS-214: thứ tự Điều khiển Agent · Từ điển KPI · Nhập dữ liệu lần đầu · Quyền theo vai trò.
  assert.deepEqual(visibleDataHubTabs(true), ["agents", "kpi", "import", "roles"]);
  assert.deepEqual(visibleDataHubTabs(false), ["agents", "kpi", "import"]);
});
