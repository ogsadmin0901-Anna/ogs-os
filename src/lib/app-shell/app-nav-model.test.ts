import { test } from "node:test";
import assert from "node:assert/strict";
import {
  APP_NAV_ITEMS,
  MY_WORK_HREF,
  activeAppNavKey,
  appNavTitle,
  bannerFor,
  isCalendarPage,
  spaceEntryHref,
  spaceIdOfPath,
  spacesFor,
  switchSpaceHref,
  visibleAppNav,
} from "./app-nav-model";

const SPACES = [
  { id: "s-scrum", name: "OGS OS", type: "SCRUM" },
  { id: "c-1", name: "CRM Bắc", type: "CRM" },
  { id: "c-2", name: "CRM Nam", type: "CRM" },
];

test("sidebar: Việc của tôi, Tất cả việc (OGS-141) rồi 01 → 09 đúng thứ tự", () => {
  assert.deepEqual(
    APP_NAV_ITEMS.map((i) => i.num),
    [null, null, "01", "02", "03", "04", "05", "06", "07", "08", "09"],
  );
  assert.equal(APP_NAV_ITEMS[1].key, "all-work");
  assert.equal(APP_NAV_ITEMS[0].href, MY_WORK_HREF);
});

test("ẩn 03 khi thiếu ceo.view, 05 khi không phải Finance", () => {
  const keys = (ceoView: boolean, financeView: boolean) =>
    visibleAppNav({ ceoView, financeView, commerceView: true, companyHubView: true }).map((i) => i.key);
  assert.ok(!keys(false, false).includes("ceo"));
  assert.ok(!keys(false, false).includes("finance"));
  assert.ok(keys(true, false).includes("ceo"));
  assert.ok(!keys(true, false).includes("finance"));
  assert.ok(keys(false, true).includes("finance"));
  assert.equal(keys(true, true).length, 10);
});

test("08 Company Hub chỉ hiện khi có quyền Xem Company Hub (OGS-34)", () => {
  const keys = (companyHubView: boolean) =>
    visibleAppNav({ ceoView: true, financeView: true, commerceView: true, companyHubView }).map((i) => i.key);
  assert.ok(keys(true).includes("company-hub"));
  assert.ok(!keys(false).includes("company-hub"));
  assert.equal(keys(false).length, 9);
});

test("ẩn 04 Commerce khi thiếu commerce.view (OGS-80 / OGS-81)", () => {
  const keys = (commerceView: boolean) =>
    visibleAppNav({ ceoView: true, financeView: true, commerceView, companyHubView: true }).map((i) => i.key);
  assert.ok(!keys(false).includes("commerce"));
  assert.ok(keys(true).includes("commerce"));
  assert.equal(APP_NAV_ITEMS.find((i) => i.key === "commerce")?.comingSoon, undefined);
});

test("01 / 02 mở space đầu tiên đúng loại theo thứ tự danh sách; không có space → trang trống", () => {
  assert.equal(spaceEntryHref("crm", SPACES), "/spaces/c-1/customers");
  assert.equal(spaceEntryHref("projects", SPACES), "/spaces/s-scrum/projects");
  assert.equal(spaceEntryHref("crm", []), "/crm");
  assert.equal(spaceEntryHref("projects", [{ id: "x", name: "X", type: "CRM" }]), "/projects");
  assert.deepEqual(spacesFor("crm", SPACES).map((s) => s.id), ["c-1", "c-2"]);
});

test("đổi space giữ cấp danh sách, bỏ phần chi tiết", () => {
  assert.equal(switchSpaceHref("/spaces/c-1/customers/abc", "crm", "c-2"), "/spaces/c-2/customers");
  assert.equal(switchSpaceHref("/spaces/c-1/pipeline", "crm", "c-2"), "/spaces/c-2/pipeline");
  assert.equal(switchSpaceHref("/spaces/c-1", "crm", "c-2"), "/spaces/c-2/customers");
  assert.equal(switchSpaceHref("/spaces/s-1", "projects", "s-2"), "/spaces/s-2/projects");
});

test("mục đang mở theo URL", () => {
  assert.equal(activeAppNavKey("/", "", SPACES), "my-work");
  assert.equal(activeAppNavKey("/calendar", "view=tasks", SPACES), "my-work");
  assert.equal(activeAppNavKey("/calendar", "view=live", SPACES), "my-work");
  assert.equal(activeAppNavKey("/calendar", "view=week", SPACES), null);
  assert.equal(activeAppNavKey("/spaces/c-2/customers/abc", "", SPACES), "crm");
  assert.equal(activeAppNavKey("/spaces/s-scrum/projects/p1", "", SPACES), "projects");
  assert.equal(activeAppNavKey("/spaces/s-scrum", "", SPACES), "projects");
  assert.equal(activeAppNavKey("/spaces/unknown/customers", "", SPACES), "crm");
  assert.equal(activeAppNavKey("/spaces", "", SPACES), null);
  assert.equal(activeAppNavKey("/spaces/new", "", SPACES), null);
  assert.equal(activeAppNavKey("/hr/employees/1", "", SPACES), "hr");
  assert.equal(activeAppNavKey("/ceo/list", "", SPACES), "ceo");
  assert.equal(activeAppNavKey("/chat/abc", "", SPACES), "chat");
  assert.equal(activeAppNavKey("/data-hub", "", SPACES), "data-hub");
  assert.equal(activeAppNavKey("/goals", "", SPACES), null);
});

test("id space trên URL", () => {
  assert.equal(spaceIdOfPath("/spaces/abc/customers"), "abc");
  assert.equal(spaceIdOfPath("/spaces/new"), null);
  assert.equal(spaceIdOfPath("/spaces"), null);
  assert.equal(spaceIdOfPath("/calendar"), null);
});

test("tên mục hiện cho người dùng chỉ có chữ, không có số 01–09 (OGS-88)", () => {
  assert.deepEqual(APP_NAV_ITEMS.map(appNavTitle), [
    "Việc của tôi",
    "Tất cả việc",
    "Khách hàng & CRM",
    "Dự án & Công việc",
    "Tổng quan CEO",
    "Commerce Operations",
    "Báo cáo & Tài chính",
    "Nhân sự & Phân quyền",
    "Data Hub",
    "Company Hub",
    "Chat",
  ]);
  for (const item of APP_NAV_ITEMS) assert.doesNotMatch(appNavTitle(item), /\b0[1-9]\b/);
});

test("banner: mục 01–09 chỉ hiện tên, không số; trang cũ lấy tên trang", () => {
  assert.deepEqual(bannerFor("/spaces/c-1/customers", "", SPACES, "OGS OS"), {
    key: "crm",
    eyebrow: "OGS OS / Khách hàng",
    title: "Khách hàng & CRM",
  });
  assert.equal(bannerFor("/data-hub", "", SPACES, "OGS OS").title, "Data Hub");
  assert.equal(bannerFor("/calendar", "view=tasks", SPACES, "OGS OS").title, "Việc của tôi");
  assert.equal(bannerFor("/users/agents/x", "", SPACES, "OGS OS").title, "Agent AI");
  assert.equal(bannerFor("/users", "", SPACES, "OGS OS").title, "Users");
  assert.equal(bannerFor("/calendar", "", SPACES, "OGS OS").title, "Calendar / Tuần làm việc");
  assert.equal(bannerFor("/la-hoac", "", SPACES, "OGS OS").title, "OGS OS");
});

test("isCalendarPage (OGS-113): /calendar (tuần làm việc) → mục Lịch sáng; tab Việc của tôi / Ca live cùng đường dẫn thì không", () => {
  assert.equal(isCalendarPage("/calendar", ""), true);
  assert.equal(isCalendarPage("/calendar", "view=waiting"), true);
  assert.equal(isCalendarPage("/calendar", "view=tasks"), false);
  assert.equal(isCalendarPage("/calendar", "view=live"), false);
  assert.equal(isCalendarPage("/chat", ""), false);
});
