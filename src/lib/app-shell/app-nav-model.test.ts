import { test } from "node:test";
import assert from "node:assert/strict";
import {
  APP_NAV_ITEMS,
  MY_WORK_HREF,
  activeAppNavKey,
  appNavTitle,
  bannerFor,
  frameSpacesOf,
  generalSpaceHref,
  generalSpaceOf,
  isClientsSpace,
  isGeneralSpace,
  isWorkItemDetailPath,
  spaceEntryHref,
  spaceIdOfPath,
  spaceSectionHref,
  spacesFor,
  switchSpaceHref,
  visibleAppNav,
} from "./app-nav-model";

const SPACES = [
  { id: "s-scrum", name: "OGS OS", type: "SCRUM" },
  { id: "c-1", name: "CRM Bắc", type: "CRM" },
  { id: "c-2", name: "CRM Nam", type: "CRM" },
];

test("sidebar: Việc của tôi, Tất cả việc (OGS-141) rồi 01 → 09 đúng thứ tự (OGS-384: General không số, ngay sau 02)", () => {
  assert.deepEqual(
    APP_NAV_ITEMS.map((i) => i.num),
    [null, null, "01", "02", null, "03", "04", "05", "06", "07", "08", "09"],
  );
  assert.equal(APP_NAV_ITEMS[4].key, "general");
  assert.equal(APP_NAV_ITEMS[1].key, "all-work");
  assert.equal(APP_NAV_ITEMS[0].href, MY_WORK_HREF);
});

test("ẩn 03 khi thiếu ceo.view, 05 khi không phải Finance", () => {
  const keys = (ceoView: boolean, financeView: boolean) =>
    visibleAppNav({ ceoView, financeView, commerceView: true, companyHubView: true, projectsView: true, dataHubView: true, hrView: true }).map((i) => i.key);
  assert.ok(!keys(false, false).includes("ceo"));
  assert.ok(!keys(false, false).includes("finance"));
  assert.ok(keys(true, false).includes("ceo"));
  assert.ok(!keys(true, false).includes("finance"));
  assert.ok(keys(false, true).includes("finance"));
  assert.equal(keys(true, true).length, 10);
});

test("08 Company Hub chỉ hiện khi có quyền Xem Company Hub (OGS-34)", () => {
  const keys = (companyHubView: boolean) =>
    visibleAppNav({ ceoView: true, financeView: true, commerceView: true, companyHubView, projectsView: true, dataHubView: true, hrView: true }).map((i) => i.key);
  assert.ok(keys(true).includes("company-hub"));
  assert.ok(!keys(false).includes("company-hub"));
  assert.equal(keys(false).length, 9);
});

test("ẩn 04 Commerce khi thiếu commerce.view (OGS-80 / OGS-81)", () => {
  const keys = (commerceView: boolean) =>
    visibleAppNav({ ceoView: true, financeView: true, commerceView, companyHubView: true, projectsView: true, dataHubView: true, hrView: true }).map((i) => i.key);
  assert.ok(!keys(false).includes("commerce"));
  assert.ok(keys(true).includes("commerce"));
  assert.equal(APP_NAV_ITEMS.find((i) => i.key === "commerce")?.comingSoon, undefined);
});

test("01 mở space CRM đầu tiên theo thứ tự danh sách; không có space → trang trống", () => {
  assert.equal(spaceEntryHref("crm", SPACES), "/spaces/c-1/customers");
  assert.equal(spaceEntryHref("crm", []), "/crm");
  assert.equal(spaceEntryHref("crm", [{ id: "s", name: "S", type: "SCRUM" }]), "/crm");
  assert.deepEqual(spacesFor("crm", SPACES).map((s) => s.id), ["c-1", "c-2"]);
});

test("OGS-149: 02 gồm cả space CRM (Clients); ≥ 2 space → trang chọn space, 1 space → mở thẳng, 0 → trang trống", () => {
  assert.deepEqual(spacesFor("projects", SPACES).map((s) => s.id), ["s-scrum", "c-1", "c-2"]);
  // Nhân viên chỉ thuộc Clients (CRM), không thuộc OGS AI OS → mở thẳng Clients.
  assert.equal(spaceEntryHref("projects", [{ id: "clients", name: "Clients", type: "CRM" }]), "/spaces/clients/projects");
  assert.equal(spaceEntryHref("projects", [{ id: "ogs", name: "OGS AI OS", type: "SCRUM" }]), "/spaces/ogs/projects");
  // ≥ 2 space có dự án → danh sách để chọn, không mở thẳng space SCRUM đầu tiên.
  assert.equal(spaceEntryHref("projects", SPACES), "/projects");
  assert.equal(spaceEntryHref("projects", []), "/projects");
  // Loại space khác (DISCOVERY cũ) không tính.
  assert.equal(spaceEntryHref("projects", [{ id: "d", name: "D", type: "DISCOVERY" }]), "/projects");
  assert.equal(spaceSectionHref("projects", "c-1"), "/spaces/c-1/projects");
});

test("đổi space giữ cấp danh sách, bỏ phần chi tiết; khác loại → trang danh sách mặc định", () => {
  assert.equal(switchSpaceHref("/spaces/c-1/customers/abc", "crm", "c-2"), "/spaces/c-2/customers");
  assert.equal(switchSpaceHref("/spaces/c-1/pipeline", "crm", "c-2"), "/spaces/c-2/pipeline");
  assert.equal(switchSpaceHref("/spaces/c-1", "crm", "c-2"), "/spaces/c-2/customers");
  assert.equal(switchSpaceHref("/spaces/s-1", "projects", "s-2"), "/spaces/s-2/projects");
  assert.equal(switchSpaceHref("/spaces/s-1/board", "projects", "c-1", false), "/spaces/c-1/projects");
});

test("mục đang mở theo URL", () => {
  assert.equal(activeAppNavKey("/", "", SPACES), "my-work");
  assert.equal(activeAppNavKey("/calendar", "view=tasks", SPACES), "my-work");
  assert.equal(activeAppNavKey("/calendar", "view=live", SPACES), "my-work");
  // OGS-294: Lịch là tab của Việc của tôi — mọi trang /calendar (Tháng, Tuần, link cũ, màn cũ chỉ mở bằng link) sáng Việc của tôi.
  for (const search of ["", "view=calendar", "view=week", "view=board", "view=items", "date=2026-12-01", "view=hours", "view=team", "view=waiting"]) {
    assert.equal(activeAppNavKey("/calendar", search, SPACES), "my-work", search);
  }
  assert.equal(activeAppNavKey("/spaces/c-2/customers/abc", "", SPACES), "crm");
  // OGS-149: tab Dự án của space CRM là nơi mục 02 mở tới.
  assert.equal(activeAppNavKey("/spaces/c-2/projects", "", SPACES), "projects");
  assert.equal(activeAppNavKey("/spaces/c-2/projects/p1", "", SPACES), "projects");
  assert.equal(activeAppNavKey("/spaces/c-2", "", SPACES), "crm");
  assert.equal(activeAppNavKey("/spaces/s-scrum/projects/p1", "", SPACES), "projects");
  assert.equal(activeAppNavKey("/spaces/s-scrum", "", SPACES), "projects");
  assert.equal(activeAppNavKey("/spaces/unknown/customers", "", SPACES), "crm");
  assert.equal(activeAppNavKey("/spaces", "", SPACES), null);
  assert.equal(activeAppNavKey("/spaces/new", "", SPACES), null);
  assert.equal(activeAppNavKey("/hr/employees/1", "", SPACES), "hr");
  // OGS-416: mục 06 mở khung People (/hr → tab mặc định); mọi tab sáng mục 06.
  assert.equal(APP_NAV_ITEMS.find((i) => i.key === "hr")?.href, "/hr");
  for (const path of ["/hr", "/hr/overview", "/hr/work", "/hr/salary", "/hr/attendance"]) assert.equal(activeAppNavKey(path, "", SPACES), "hr", path);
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

test("OGS-262: trang chi tiết việc — chỉ đúng /spaces/<id>/work-items/<itemId>", () => {
  assert.equal(isWorkItemDetailPath("/spaces/abc/work-items/xyz"), true);
  assert.equal(isWorkItemDetailPath("/spaces/abc/work-items/xyz/"), true);
  assert.equal(isWorkItemDetailPath("/spaces/abc/work-items/xyz/spec"), false);
  assert.equal(isWorkItemDetailPath("/spaces/abc/work-items"), false);
  assert.equal(isWorkItemDetailPath("/spaces/abc/customers/xyz"), false);
  assert.equal(isWorkItemDetailPath("/spaces/new/work-items/xyz"), false);
  assert.equal(isWorkItemDetailPath("/calendar"), false);
});

test("OGS-262: chỉ space mã CRM (Clients) là space Khách hàng — space loại CRM khác giữ tên riêng", () => {
  assert.equal(isClientsSpace({ key: "CRM" }), true);
  assert.equal(isClientsSpace({ key: "crm" }), true);
  assert.equal(isClientsSpace({ key: "CRMN" }), false);
  assert.equal(isClientsSpace({ key: "FIN" }), false);
  assert.equal(isClientsSpace({}), false);
  assert.equal(isClientsSpace({ key: null }), false);
  assert.equal(isClientsSpace(null), false);
  assert.equal(isClientsSpace(undefined), false);
});

test("tên mục hiện cho người dùng chỉ có chữ, không có số 01–09 (OGS-88)", () => {
  assert.deepEqual(APP_NAV_ITEMS.map(appNavTitle), [
    "Công việc",
    "Tất cả việc",
    "Khách hàng",
    "Dự án & Công việc",
    "General",
    "Tổng quan CEO",
    "Vận hành thương mại",
    "Báo cáo & Tài chính",
    "Nhân sự & Phân quyền",
    "Hệ thống",
    "Company Hub",
    "Chat",
  ]);
  for (const item of APP_NAV_ITEMS) assert.doesNotMatch(appNavTitle(item), /\b0[1-9]\b/);
});

test("banner: mục 01–09 chỉ hiện tên, không số; trang cũ lấy tên trang", () => {
  assert.deepEqual(bannerFor("/spaces/c-1/customers", "", SPACES, "OGS OS"), {
    key: "crm",
    eyebrow: "OGS OS / Khách hàng",
    title: "Khách hàng",
  });
  assert.equal(bannerFor("/data-hub", "", SPACES, "OGS OS").title, "Hệ thống");
  assert.equal(bannerFor("/calendar", "view=tasks", SPACES, "OGS OS").title, "Công việc");
  assert.equal(bannerFor("/users/agents/x", "", SPACES, "OGS OS").title, "Agent AI");
  assert.equal(bannerFor("/users", "", SPACES, "OGS OS").title, "Users");
  // OGS-294: tab Lịch nằm trong trang Việc của tôi → cùng tiêu đề.
  assert.equal(bannerFor("/calendar", "", SPACES, "OGS OS").title, "Công việc");
  assert.equal(bannerFor("/calendar", "view=week", SPACES, "OGS OS").title, "Công việc");
  assert.equal(bannerFor("/la-hoac", "", SPACES, "OGS OS").title, "OGS OS");
});

test("OGS-294: menu cũ không có mục Lịch (Lịch là tab trong Việc của tôi)", () => {
  assert.ok(!APP_NAV_ITEMS.some((i) => i.href.split("?")[0] === "/calendar" && i.key !== "my-work"));
  assert.equal(APP_NAV_ITEMS.find((i) => i.key === "my-work")?.href, MY_WORK_HREF);
});

// ---------- OGS-381: khung space FIN / space CRM trung tính ----------

const FRAME_SPACES = [
  { id: "clients", name: "Clients", type: "CRM", key: "CRM" },
  { id: "fin", name: "Finance", type: "CRM", key: "FIN" },
  { id: "pep", name: "Nhân sự", type: "CRM", key: "PEP" },
  { id: "ogs", name: "OGS OS", type: "SCRUM", key: "OGS" },
];

test("OGS-381: việc FIN nằm trong khung Báo cáo & Tài chính — không phải Khách hàng", () => {
  assert.equal(activeAppNavKey("/spaces/fin/work-items/w1", "", FRAME_SPACES), "finance");
  assert.deepEqual(bannerFor("/spaces/fin/work-items/w1", "", FRAME_SPACES, "OGS OS"), {
    key: "finance",
    eyebrow: "OGS OS / Tài chính",
    title: "Báo cáo & Tài chính",
  });
  // Cài đặt space FIN vẫn thuộc Hệ thống.
  assert.equal(activeAppNavKey("/spaces/fin/settings", "", FRAME_SPACES), "data-hub");
  assert.equal(bannerFor("/spaces/fin/settings", "", FRAME_SPACES, "OGS OS").title, "Hệ thống");
});

test("OGS-381: space Clients giữ khung Khách hàng như cũ", () => {
  assert.equal(activeAppNavKey("/spaces/clients/work-items/w1", "", FRAME_SPACES), "crm");
  assert.equal(bannerFor("/spaces/clients/work-items/w1", "", FRAME_SPACES, "OGS OS").title, "Khách hàng");
  assert.equal(activeAppNavKey("/spaces/clients/projects", "", FRAME_SPACES), "projects");
});

test("OGS-381: space loại CRM khác Clients → khung trung tính (tiêu đề là tên space, không chữ Khách hàng)", () => {
  for (const path of ["/spaces/pep", "/spaces/pep/board", "/spaces/pep/work-items/w1"]) {
    const banner = bannerFor(path, "", FRAME_SPACES, "OGS OS");
    assert.equal(banner.title, "Nhân sự", path);
    assert.doesNotMatch(`${banner.eyebrow} ${banner.title}`, /Khách hàng/, path);
    assert.notEqual(activeAppNavKey(path, "", FRAME_SPACES), "crm", path);
  }
  // Cài đặt space trung tính vẫn là Hệ thống.
  assert.equal(bannerFor("/spaces/pep/settings", "", FRAME_SPACES, "OGS OS").title, "Hệ thống");
});

test("OGS-381: mục Khách hàng chỉ mở space Clients; mục Dự án không liệt kê space FIN", () => {
  assert.deepEqual(spacesFor("crm", FRAME_SPACES).map((s) => s.id), ["clients"]);
  assert.equal(spaceEntryHref("crm", FRAME_SPACES), "/spaces/clients/customers");
  // Chỉ có space FIN / trung tính → mục Khách hàng về trang trống, không mở trang Khách hàng của space khác.
  assert.equal(spaceEntryHref("crm", FRAME_SPACES.filter((s) => s.id !== "clients")), "/crm");
  assert.deepEqual(spacesFor("projects", FRAME_SPACES).map((s) => s.id), ["clients", "pep", "ogs"]);
});

test("OGS-381: người không là thành viên space FIN (Admin / CEO) vẫn thấy khung Báo cáo & Tài chính — frameSpacesOf", () => {
  const member = FRAME_SPACES.filter((s) => s.id !== "fin");
  const fin = FRAME_SPACES.find((s) => s.id === "fin")!;
  // Thiếu space FIN trong danh sách → khung đoán theo đường dẫn (không phải Tài chính).
  assert.notEqual(activeAppNavKey("/spaces/fin/work-items/w1", "", member), "finance");
  const frame = frameSpacesOf(member, fin);
  assert.deepEqual(frame.map((s) => s.id), ["clients", "pep", "ogs", "fin"]);
  assert.equal(activeAppNavKey("/spaces/fin/work-items/w1", "", frame), "finance");
  assert.equal(bannerFor("/spaces/fin/work-items/w1", "", frame, "OGS OS").title, "Báo cáo & Tài chính");
  // Đã là thành viên / không có space FIN → giữ nguyên danh sách; space FIN không lọt vào mục Khách hàng / Dự án.
  assert.deepEqual(frameSpacesOf(FRAME_SPACES, fin).map((s) => s.id), FRAME_SPACES.map((s) => s.id));
  assert.deepEqual(frameSpacesOf(member, null).map((s) => s.id), member.map((s) => s.id));
  assert.ok(!spacesFor("crm", frame).some((s) => s.id === "fin"));
  assert.ok(!spacesFor("projects", frame).some((s) => s.id === "fin"));
});

// ---------- OGS-384: mục General ----------

const GEN = { id: "g-1", name: "General", type: "SIMPLE", key: "GEN" };

test("OGS-384: space General = mã GEN (không phân biệt hoa thường) + loại SIMPLE", () => {
  assert.equal(isGeneralSpace(GEN), true);
  assert.equal(isGeneralSpace({ ...GEN, key: " gen " }), true);
  // Chưa chạy SQL OGS-355 (GEN còn loại CRM) → không phải space General.
  assert.equal(isGeneralSpace({ ...GEN, type: "CRM" }), false);
  assert.equal(isGeneralSpace({ ...GEN, key: "OGS" }), false);
  assert.equal(isGeneralSpace(undefined), false);
});

test("OGS-384: link General mở thẳng space GEN khi người xem là thành viên; Admin không là thành viên → không có", () => {
  assert.equal(generalSpaceHref([...SPACES, GEN]), "/spaces/g-1");
  assert.equal(generalSpaceHref([...SPACES, { ...GEN, member: true }]), "/spaces/g-1");
  assert.equal(generalSpaceHref([...SPACES, { ...GEN, member: false }]), null);
  assert.equal(generalSpaceHref(SPACES), null);
  assert.equal(generalSpaceOf([{ ...GEN, type: "CRM" }]), undefined);
});

test("OGS-384: mục General chỉ hiện khi generalView (mặc định ẩn)", () => {
  const access = { ceoView: true, financeView: true, commerceView: true, companyHubView: true, projectsView: true, dataHubView: true, hrView: true };
  assert.ok(!visibleAppNav(access).some((i) => i.key === "general"));
  const keys = visibleAppNav({ ...access, generalView: true }).map((i) => i.key);
  assert.equal(keys[keys.indexOf("projects") + 1], "general");
});

test("OGS-384: trang trong space General sáng mục General, banner ghi General; cài đặt space vẫn thuộc Hệ thống", () => {
  const spaces = [...SPACES, GEN];
  assert.equal(activeAppNavKey("/spaces/g-1", "", spaces), "general");
  assert.equal(activeAppNavKey("/spaces/g-1/board", "", spaces), "general");
  assert.equal(activeAppNavKey("/spaces/g-1/work-items/w-1", "", spaces), "general");
  assert.equal(activeAppNavKey("/spaces/g-1/settings", "", spaces), "data-hub");
  assert.equal(bannerFor("/spaces/g-1/board", "", spaces, "Ogs OS").title, "General");
  // Trang /spaces (danh sách space) không bị coi là mục General.
  assert.notEqual(activeAppNavKey("/spaces", "", spaces), "general");
});
