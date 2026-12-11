// node:test — chạy: node --import tsx --test src/lib/crm/customer-profile-model.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CUSTOMER_PROFILE_TABS,
  countOrNone,
  customerProfileHref,
  parseCustomerProfileView,
  pickProfileStatus,
  runningCustomerProjects,
  servingProfileStatus,
  summarizeCustomerWork,
  visibleCustomerProfileTabs,
} from "@/lib/crm/customer-profile-model";

test("thứ tự tab: Tổng quan · Thông tin & Đầu mối · Deal · Dự án & Việc · Hoạt động · Hợp đồng & Thanh toán", () => {
  assert.deepEqual(
    CUSTOMER_PROFILE_TABS.map((t) => t.label),
    ["Tổng quan", "Thông tin & Đầu mối", "Deal", "Dự án & Việc", "Hoạt động", "Hợp đồng & Thanh toán"],
  );
});

test("tab 6 chỉ hiện khi có quyền Finance", () => {
  assert.deepEqual(visibleCustomerProfileTabs(false).map((t) => t.key), ["overview", "info", "deals", "work", "activity"]);
  assert.deepEqual(visibleCustomerProfileTabs(true).map((t) => t.key), ["overview", "info", "deals", "work", "activity", "finance"]);
});

test("parse: không có tab / tab lạ → Tổng quan; bộ lọc lạ bị bỏ", () => {
  assert.deepEqual(parseCustomerProfileView({}), { tab: "overview", section: "timeline", dealStatus: null });
  assert.equal(parseCustomerProfileView({ tab: "xyz" }).tab, "overview");
  assert.equal(parseCustomerProfileView({ tab: "__proto__" }).tab, "overview");
  assert.equal(parseCustomerProfileView({ tab: "deals", dealStatus: "abc" }).dealStatus, null);
  assert.equal(parseCustomerProfileView({ tab: ["deals", "work"], dealStatus: ["open"] }).dealStatus, "open");
});

test("parse: bộ lọc chỉ áp cho đúng tab", () => {
  assert.deepEqual(parseCustomerProfileView({ tab: "deals", dealStatus: "open" }), { tab: "deals", section: "timeline", dealStatus: "open" });
  assert.deepEqual(parseCustomerProfileView({ tab: "work", dealStatus: "open" }), { tab: "work", section: "timeline", dealStatus: null });
  assert.equal(parseCustomerProfileView({ tab: "finance" }).tab, "finance");
  assert.equal(parseCustomerProfileView({ tab: "info" }).tab, "info");
});

test("parse: link cũ ?tab=timeline|activities|comments|history → tab Hoạt động đúng mục", () => {
  assert.deepEqual(parseCustomerProfileView({ tab: "comments" }), { tab: "activity", section: "comments", dealStatus: null });
  assert.equal(parseCustomerProfileView({ tab: "history" }).section, "history");
  assert.equal(parseCustomerProfileView({ tab: "timeline" }).section, "timeline");
  assert.equal(parseCustomerProfileView({ tab: "activities" }).section, "activities");
  assert.equal(parseCustomerProfileView({ tab: "activity", section: "comments" }).section, "comments");
  assert.equal(parseCustomerProfileView({ tab: "activity", section: "nope" }).section, "timeline");
  // ?compose= (khung soạn ở Dòng thời gian) không kèm tab → Hoạt động / Dòng thời gian.
  assert.deepEqual(parseCustomerProfileView({ compose: "todo" }).tab, "activity");
});

test("href: Tổng quan = đường gốc; bộ lọc chỉ ghi cho đúng tab", () => {
  const base = "/spaces/s/customers/c";
  assert.equal(customerProfileHref(base, "overview"), base);
  assert.equal(customerProfileHref(base, "deals", { dealStatus: "open" }), `${base}?tab=deals&dealStatus=open`);
  assert.equal(customerProfileHref(base, "work", { due: "overdue" }), `${base}?tab=work&due=overdue`);
  assert.equal(customerProfileHref(base, "work", { dealStatus: "open" }), `${base}?tab=work`);
  assert.equal(customerProfileHref(base, "activity", { section: "comments" }), `${base}?tab=activity&section=comments`);
  assert.equal(customerProfileHref(base, "activity", { section: "timeline" }), `${base}?tab=activity`);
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
