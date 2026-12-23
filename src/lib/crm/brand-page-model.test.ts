// node:test — chạy: node --import tsx --test src/lib/crm/brand-page-model.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { BRAND_LIVE_TABS, BRAND_TABS, brandPageHref, isBrandTab, resolveBrandTab, visibleBrandTabs, type BrandViewer } from "./brand-page-model";
import type { WorkViewScope } from "@/lib/tasks/work-view-model";

const limited = (...groups: ("finance" | "people" | "manager" | "staff")[]): WorkViewScope => ({
  kind: "limited",
  userId: "u1",
  groups,
  clientTeamIds: [],
  internalTeamIds: [],
  ownTeamId: null,
});

const CEO: BrandViewer = { scope: { kind: "all" }, commerceView: true, annexView: true };
const MGR: BrandViewer = { scope: limited("manager"), commerceView: true, annexView: false };
const STAFF: BrandViewer = { scope: limited("staff"), commerceView: true, annexView: false };
const FIN: BrandViewer = { scope: limited("finance"), commerceView: true, annexView: true };
const PPL: BrandViewer = { scope: limited("people"), commerceView: false, annexView: false };

const keys = (v: BrandViewer) => visibleBrandTabs(v).map((t) => t.key);
const stateOf = (v: BrandViewer, key: string) => visibleBrandTabs(v).find((t) => t.key === key)?.state ?? null;

test("9 tab đúng thứ tự Mockup V6.3", () => {
  assert.deepEqual(
    [...BRAND_TABS],
    ["overview", "brief", "pre-contract", "quotes", "pre-sign", "annexes", "plan-budget", "projects", "commerce"],
  );
  assert.deepEqual(keys(CEO), [...BRAND_TABS], "CEO thấy đủ 9 tab");
  assert.ok(visibleBrandTabs(CEO).every((t) => t.state === "open"));
  assert.deepEqual([...BRAND_LIVE_TABS], ["quotes", "annexes"], "chỉ 2 tab dùng lại màn đã có; Kế hoạch & ngân sách là Đang xây dựng");
});

test("Brief đề xuất: CEO / Manager / Staff mở được; Finance, People thấy tab khoá", () => {
  assert.equal(stateOf(CEO, "brief"), "open");
  assert.equal(stateOf(MGR, "brief"), "open");
  assert.equal(stateOf(STAFF, "brief"), "open");
  assert.equal(stateOf(FIN, "brief"), "locked");
  assert.equal(stateOf(PPL, "brief"), "locked");
  assert.equal(stateOf({ ...FIN, scope: limited("finance", "staff") }, "brief"), "open", "nhiều vai → hợp quyền");
});

test("Vận hành thương mại: cùng luật hồ sơ khách — Finance không thấy, thiếu commerce.view không thấy", () => {
  assert.ok(keys(MGR).includes("commerce"));
  assert.ok(keys(STAFF).includes("commerce"));
  assert.ok(!keys(FIN).includes("commerce"), "Finance không thấy tab");
  assert.ok(!keys(PPL).includes("commerce"));
  assert.ok(!keys({ ...MGR, commerceView: false }).includes("commerce"));
  assert.equal(keys(FIN).length, 8);
});

test("Phụ lục & PRJ: ai xem được phụ lục ở Tài chính thì mở; người khác thấy tab khoá", () => {
  assert.equal(stateOf(CEO, "annexes"), "open");
  assert.equal(stateOf(FIN, "annexes"), "open");
  assert.equal(stateOf(MGR, "annexes"), "locked");
  assert.equal(stateOf(STAFF, "annexes"), "locked");
  assert.equal(stateOf(PPL, "annexes"), "locked");
});

test("?tab= sai, tab khoá, tab ẩn → Tổng quan", () => {
  assert.equal(resolveBrandTab(undefined, visibleBrandTabs(CEO)), "overview");
  assert.equal(resolveBrandTab("xyz", visibleBrandTabs(CEO)), "overview");
  assert.equal(resolveBrandTab("quotes", visibleBrandTabs(CEO)), "quotes");
  assert.equal(resolveBrandTab(["annexes", "quotes"], visibleBrandTabs(FIN)), "annexes");
  assert.equal(resolveBrandTab("brief", visibleBrandTabs(FIN)), "overview", "tab khoá");
  assert.equal(resolveBrandTab("annexes", visibleBrandTabs(MGR)), "overview", "tab khoá");
  assert.equal(resolveBrandTab("commerce", visibleBrandTabs(FIN)), "overview", "tab ẩn");
  assert.equal(resolveBrandTab("constructor", visibleBrandTabs(CEO)), "overview");
});

test("isBrandTab / brandPageHref", () => {
  assert.ok(isBrandTab("plan-budget"));
  assert.ok(!isBrandTab("toString"));
  assert.equal(brandPageHref("s1", "c1", "b1"), "/spaces/s1/customers/c1/brands/b1");
  assert.equal(brandPageHref("s1", "c1", "b1", "quotes"), "/spaces/s1/customers/c1/brands/b1?tab=quotes");
});
