import { test } from "node:test";
import assert from "node:assert/strict";
import { DATA_HUB_TABS, parseDataHubTab } from "./data-hub-types";

// OGS-183: trang Hệ thống có 3 tab — Điều khiển Agent, Từ điển KPI, Quyền theo vai trò (chỉ người có quyền xem bảng quyền).

test("parseDataHubTab: agents / kpi / roles; giá trị lạ → agents", () => {
  assert.equal(parseDataHubTab("roles"), "roles");
  assert.equal(parseDataHubTab(["kpi", "roles"]), "kpi");
  assert.equal(parseDataHubTab("import"), "import");
  assert.equal(parseDataHubTab("spaces"), "spaces");
  assert.equal(parseDataHubTab("module-map"), "agents");
  assert.equal(parseDataHubTab(undefined), "agents");
});

test("DATA_HUB_TABS: đủ 5 tab đúng thứ tự (OGS-257: cả trang chỉ CEO nên CEO thấy đủ)", () => {
  // OGS-214: thứ tự Điều khiển Agent · Từ điển KPI · Nhập dữ liệu lần đầu · Quyền theo vai trò; OGS-238: thêm Không gian cuối.
  assert.deepEqual([...DATA_HUB_TABS], ["agents", "kpi", "import", "roles", "spaces"]);
});
