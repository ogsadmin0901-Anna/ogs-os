import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_PLAN_FILTERS } from "./my-work-plan-model";
import {
  activeFilterPanelItems,
  countFilterPanel,
  countMobileFilters,
  isPlanFiltered,
  resetFilterPanelFilters,
  type FilterPanelState,
} from "./my-work-filter-model";

const base: FilterPanelState = { priorities: [], waiting: false, kind: "people", groupBy: "space" };

test("OGS-315: mặc định → số 0 (nút không hiện số)", () => {
  assert.equal(countFilterPanel(base), 0);
  assert.equal(countFilterPanel({ ...base, kind: null, groupBy: null }), 0);
});

test("OGS-315 AC2: chọn Chỉ Dev/Agent → 1", () => {
  assert.equal(countFilterPanel({ ...base, kind: "agent" }), 1);
  assert.equal(countFilterPanel({ ...base, kind: "all" }), 1);
});

test("OGS-315 AC7: ?priority=P0&wait=1&kind=all → 3", () => {
  assert.equal(countFilterPanel({ ...base, priorities: ["P0"], waiting: true, kind: "all" }), 3);
  assert.deepEqual(activeFilterPanelItems({ ...base, priorities: ["P0"], waiting: true, kind: "all" }), ["priority", "waiting", "kind"]);
});

test("OGS-315: Ưu tiên chọn nhiều mức vẫn tính 1", () => {
  assert.equal(countFilterPanel({ ...base, priorities: ["P0", "P1", "P2"] }), 1);
});

test("OGS-315: Nhóm theo khác Khối tính 1; mục không hiện không đếm", () => {
  assert.equal(countFilterPanel({ ...base, groupBy: "pic" }), 1);
  assert.equal(countFilterPanel({ ...base, groupBy: null }), 0);
  assert.equal(countFilterPanel({ ...base, kind: null }), 0);
});

test("OGS-315 AC4: điện thoại đếm như máy tính + Không gian, Phạm vi, Dự án, Trạng thái", () => {
  const mobile = { ...base, workspace: null, scopeChanged: false, project: null, statusChanged: false };
  assert.equal(countMobileFilters(mobile), 0);
  assert.equal(countMobileFilters({ ...mobile, kind: "agent" }), 1);
  assert.equal(countMobileFilters({ ...mobile, workspace: "ai_os" }), 1);
  assert.equal(
    countMobileFilters({ ...mobile, priorities: ["P1"], waiting: true, kind: "all", workspace: "client", scopeChanged: true, project: "p1", statusChanged: true }),
    7,
  );
});

test("OGS-315: Đặt lại trong khung Lọc bỏ Ưu tiên + Chờ người khác, giữ ô trạng thái / Không gian", () => {
  const next = resetFilterPanelFilters({ status: "open", priorities: ["P0"], workspace: "people", waiting: true });
  assert.deepEqual(next, { status: "open", priorities: [], workspace: "people", waiting: false });
});

test("OGS-315: đang lọc gồm cả mục trong khung Lọc", () => {
  assert.equal(isPlanFiltered({ filters: DEFAULT_PLAN_FILTERS, search: "", panel: base }), false);
  assert.equal(isPlanFiltered({ filters: DEFAULT_PLAN_FILTERS, search: "", panel: { ...base, kind: "agent" } }), true);
  assert.equal(isPlanFiltered({ filters: DEFAULT_PLAN_FILTERS, search: "  ", panel: base }), false);
  assert.equal(isPlanFiltered({ filters: DEFAULT_PLAN_FILTERS, search: "abc", panel: base }), true);
  assert.equal(isPlanFiltered({ filters: { ...DEFAULT_PLAN_FILTERS, workspace: "ai_os" }, search: "", panel: base }), true);
  assert.equal(isPlanFiltered({ filters: { ...DEFAULT_PLAN_FILTERS, status: "done" }, search: "", panel: base }), true);
});
