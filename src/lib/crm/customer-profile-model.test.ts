// node:test — chạy: node --import tsx --test src/lib/crm/customer-profile-model.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CUSTOMER_PROFILE_TABS,
  canSeeCommerceTab,
  countOrNone,
  customerListHref,
  customerProfileHref,
  parseCustomerProfileView,
  pickProfileStatus,
  resolveCustomerProfileView,
  runningCustomerProjects,
  servingProfileStatus,
  summarizeCustomerWork,
  visibleCustomerProfileTabs,
} from "@/lib/crm/customer-profile-model";
import { workViewScopeOf, type WorkViewScope } from "@/lib/tasks/work-view-model";

test("OGS-210: 4 tab trên URL theo Mockup V6.3 (tab Danh sách là link riêng)", () => {
  assert.deepEqual(
    CUSTOMER_PROFILE_TABS.map((t) => t.label),
    ["Tổng quan", "Thông tin & Đầu mối", "Danh mục việc", "Vận hành thương mại"],
  );
});

test("tab Vận hành thương mại chỉ hiện khi đủ quyền", () => {
  assert.deepEqual(visibleCustomerProfileTabs(false).map((t) => t.key), ["overview", "info", "catalog"]);
  assert.deepEqual(visibleCustomerProfileTabs(true).map((t) => t.key), ["overview", "info", "catalog", "commerce"]);
});

const scopeOf = (roleKeys: string[], isAdmin = false): WorkViewScope =>
  workViewScopeOf({ userId: "u1", isAdmin, isBot: false, roleKeys, teamId: "t1", managedTeamIds: [] });

test("canSeeCommerceTab: CEO / Manager / Staff có commerce.view; chỉ Finance (hoặc thiếu commerce.view) không thấy (AC2)", () => {
  assert.equal(canSeeCommerceTab(scopeOf(["v63_ceo"]), true), true);
  assert.equal(canSeeCommerceTab(scopeOf([], true), true), true);
  assert.equal(canSeeCommerceTab(scopeOf(["v63_mgr"]), true), true);
  assert.equal(canSeeCommerceTab(scopeOf(["v63_staff"]), true), true);
  assert.equal(canSeeCommerceTab(scopeOf(["v63_fin"]), true), false);
  assert.equal(canSeeCommerceTab(scopeOf(["v63_ppl"]), true), false);
  // Vừa Finance vừa Manager → vẫn thấy (G3).
  assert.equal(canSeeCommerceTab(scopeOf(["v63_fin", "v63_mgr"]), true), true);
  // Thiếu commerce.view → không thấy, dù là CEO.
  assert.equal(canSeeCommerceTab(scopeOf(["v63_ceo"]), false), false);
  assert.equal(canSeeCommerceTab(undefined, true), false);
});

test("parse: không có tab / tab lạ / rỗng → Tổng quan", () => {
  assert.deepEqual(parseCustomerProfileView({}), { tab: "overview", notice: null });
  assert.equal(parseCustomerProfileView({ tab: "xyz" }).tab, "overview");
  assert.equal(parseCustomerProfileView({ tab: "" }).tab, "overview");
  assert.equal(parseCustomerProfileView({ tab: "__proto__" }).tab, "overview");
  assert.equal(parseCustomerProfileView({ tab: "constructor" }).tab, "overview");
  assert.equal(parseCustomerProfileView({ tab: ["catalog", "info"] }).tab, "catalog");
  assert.equal(parseCustomerProfileView({ tab: "info" }).tab, "info");
  assert.equal(parseCustomerProfileView({ tab: "commerce" }).tab, "commerce");
});

test("parse: link cũ ?tab= chuyển về tab mới gần nhất (AC4 — spec mục 5)", () => {
  assert.deepEqual(parseCustomerProfileView({ tab: "deals" }), { tab: "overview", notice: null });
  assert.deepEqual(parseCustomerProfileView({ tab: "work" }), { tab: "catalog", notice: null });
  assert.deepEqual(parseCustomerProfileView({ tab: "activity" }), { tab: "info", notice: null });
  assert.deepEqual(parseCustomerProfileView({ tab: "finance" }), { tab: "overview", notice: "financeMoved" });
  for (const old of ["timeline", "activities", "comments", "history"]) assert.equal(parseCustomerProfileView({ tab: old }).tab, "info");
  // ?compose= (khung soạn ở Dòng thời gian) không kèm tab → Thông tin & Đầu mối (phần Hoạt động).
  assert.equal(parseCustomerProfileView({ compose: "todo" }).tab, "info");
});

test("resolve: mở thẳng ?tab=commerce khi không đủ quyền → Tổng quan (AC2)", () => {
  const view = parseCustomerProfileView({ tab: "commerce" });
  assert.deepEqual(resolveCustomerProfileView(view, visibleCustomerProfileTabs(false)), { tab: "overview", notice: null });
  assert.deepEqual(resolveCustomerProfileView(view, visibleCustomerProfileTabs(true)), { tab: "commerce", notice: null });
  const fin = parseCustomerProfileView({ tab: "finance" });
  assert.deepEqual(resolveCustomerProfileView(fin, visibleCustomerProfileTabs(false)), { tab: "overview", notice: "financeMoved" });
});

test("href: Tổng quan = đường gốc; ?due= chỉ ghi cho Danh mục việc; khối Hoạt động = #neo", () => {
  const base = "/spaces/s/customers/c";
  assert.equal(customerProfileHref(base, "overview"), base);
  assert.equal(customerProfileHref(base, "catalog", { due: "overdue" }), `${base}?tab=catalog&due=overdue`);
  assert.equal(customerProfileHref(base, "info", { due: "overdue" }), `${base}?tab=info`);
  assert.equal(customerProfileHref(base, "info", { section: "history" }), `${base}?tab=info#customer-activity-history`);
  assert.equal(customerProfileHref(base, "commerce"), `${base}?tab=commerce`);
});

test("customerListHref: về danh sách khách giữ bộ lọc đã lưu; giá trị lạ → trang gốc", () => {
  assert.equal(customerListHref("s1", "?f=abc&pic=u1"), "/spaces/s1/customers?f=abc&pic=u1");
  assert.equal(customerListHref("s1", null), "/spaces/s1/customers");
  assert.equal(customerListHref("s1", "?"), "/spaces/s1/customers");
  assert.equal(customerListHref("s1", "f=abc"), "/spaces/s1/customers");
  assert.equal(customerListHref("s1", "?a=1#x"), "/spaces/s1/customers");
  assert.equal(customerListHref("s1", "?a=1 2"), "/spaces/s1/customers");
  assert.equal(customerListHref("s1", `?${"x".repeat(3000)}`), "/spaces/s1/customers");
});

const vn = (local: string) => new Date(`${local}+07:00`);

test("summarizeCustomerWork: dự án đang chạy, đến hạn / quá hạn theo luật lọc của tab, việc tiếp theo = hạn sớm nhất chưa xong", () => {
  const now = vn("2026-12-08T12:00:00");
  const tasks = [
    { id: "a", status: "TODO", assigneeId: null, deadlineAt: vn("2026-12-10T09:00:00") },
    { id: "b", status: "IN_PROGRESS", assigneeId: null, deadlineAt: vn("2026-12-01T09:00:00") },
    { id: "c", status: "DONE", assigneeId: null, deadlineAt: vn("2026-11-01T09:00:00") },
    { id: "d", status: "TODO", assigneeId: null },
    { id: "e", status: "TODO", assigneeId: null, deadlineAt: vn("2026-12-30T09:00:00") },
    { id: "f", status: "TODO", assigneeId: null, deadlineAt: vn("2026-12-08T17:00:00") },
  ];
  const projects = [{ status: "ON_TRACK" }, { status: "PENDING" }, { status: "DONE" }, { status: "PAUSED" }];
  const s = summarizeCustomerWork({ projects, tasks }, now);
  assert.equal(s.runningProjects, 2);
  assert.equal(s.soon, 2);
  assert.equal(s.overdue, 1);
  assert.equal(s.next?.id, "b");
  assert.deepEqual(summarizeCustomerWork({ projects: [], tasks: [] }, now), { runningProjects: 0, soon: 0, overdue: 0, next: null });
});

test("countOrNone: 0 / thiếu → null (thẻ hiện Chưa có)", () => {
  assert.equal(countOrNone(0), null);
  assert.equal(countOrNone(undefined), null);
  assert.equal(countOrNone(2), 2);
});

test("pickProfileStatus: tên Trạng thái hồ sơ (dạng getCustomer360 của OGS-57), chưa có → null", () => {
  assert.equal(pickProfileStatus({ id: "c1" }), null);
  assert.equal(pickProfileStatus({ id: "c1", profileStatus: null }), null);
  const fromOgs57: { id: string; profileStatus: { id: string; name: string } | null } = { id: "c1", profileStatus: { id: "x", name: "Pitching" } };
  assert.equal(pickProfileStatus(fromOgs57), "Pitching");
  assert.equal(pickProfileStatus({ id: "c1", profileStatus: { name: " Dealing contract " } }), "Dealing contract");
  assert.equal(pickProfileStatus({ id: "c1", profileStatus: { name: "  " } }), null);
});

test("parseOpenDealId: id hợp lệ mới nhận (OGS-62 ?deal=)", async () => {
  const { parseOpenDealId } = await import("./customer-profile-model");
  assert.equal(parseOpenDealId("ckdeal123"), "ckdeal123");
  assert.equal(parseOpenDealId(["d1", "d2"]), "d1");
  assert.equal(parseOpenDealId(undefined), null);
  assert.equal(parseOpenDealId(""), null);
  assert.equal(parseOpenDealId("a/b"), null);
  assert.equal(parseOpenDealId("x".repeat(41)), null);
});

test("OGS-142: khối Dự án ở Tổng quan — dự án đang chạy bỏ Hoàn thành / Tạm dừng / Đã huỷ, giữ thứ tự", () => {
  const projects = [
    { id: "a", status: "ON_TRACK" },
    { id: "b", status: "DONE" },
    { id: "c", status: "PENDING" },
    { id: "d", status: "PAUSED" },
    { id: "e", status: "CANCELLED" },
    { id: "f", status: "AT_RISK" },
  ];
  assert.deepEqual(runningCustomerProjects(projects).map((p) => p.id), ["a", "c", "f"]);
  assert.deepEqual(runningCustomerProjects([]), []);
});

test("OGS-142: trạng thái đang phục vụ gợi ý khi deal Thắng = mục Active của danh mục", () => {
  const statuses = [{ id: "1", name: "Pitching" }, { id: "2", name: " active " }, { id: "3", name: "Inactive/ Closed" }];
  assert.equal(servingProfileStatus(statuses)?.id, "2");
  assert.equal(servingProfileStatus([{ id: "1", name: "Pitching" }]), null);
});
