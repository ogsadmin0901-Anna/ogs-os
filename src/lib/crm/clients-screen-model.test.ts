import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { workViewScopeOf, type ViewGroup, type WorkViewScope } from "@/lib/tasks/work-view-model";
import type { V63Role } from "@/lib/rbac/v63-model";
import {
  ALL_SERVICES,
  CLIENTS_TABS,
  brandCreateHref,
  canSeeClientFinance,
  canonicalClientsSearch,
  clientRowHref,
  clientStatusTone,
  clientsMainAction,
  clientsTabHref,
  parseWorkStatusParam,
  applyTemplateHref,
  clientsViewerOf,
  isClientsWorkWriter,
  commerceTabHref,
  compareClientRows,
  contractStatusTone,
  isClientsAreaPath,
  isClientsScreenPath,
  isClientsStudioPath,
  isWorkAreaVisible,
  workAreaWhere,
  legacyProfileHref,
  matchesClientSearch,
  filterClientRows,
  isClientListFiltered,
  parseClientParam,
  parseClientSection,
  parseClientsListView,
  parseWorkChip,
  resolveClientsTab,
  selectedInScope,
  DEFAULT_CLIENT_LIST_STATUS,
  nextClientSort,
  parseClientListStatus,
  sortClientRows,
} from "./clients-screen-model";

// OGS-356 — Client Studio V3 (US0): 4 tab, bảng chuyển link cũ, hàm quyền theo vai + khối việc, nút chính theo tab, ô Phạm vi khách hàng.
// Phần dưới (tìm / lọc / xếp dòng, kiểu tag) giữ từ OGS-247 / OGS-264 / OGS-299.

const limited = (...groups: ViewGroup[]): WorkViewScope => ({ kind: "limited", userId: "u1", groups, clientTeamIds: ["t1"], internalTeamIds: [], ownTeamId: "t1" });
const viewer = (scope: WorkViewScope, canSeeMoney = false) => clientsViewerOf({ scope, isBot: false, canSeeMoney, v63Role: null });

const ceo = viewer({ kind: "all" }, true);
const finance = viewer(limited("finance"), true);
// OGS-329: tài khoản giữ nhiều vai (Tài chính & Nhân sự + Quản lý kinh doanh) — quyền gộp.
const finMgr = viewer(limited("finance", "people", "manager"), true);
const manager = viewer(limited("manager"));
const staff = viewer(limited("staff"));
const people = viewer(limited("people"));

test("4 tab đúng thứ tự: Danh sách · Client 360 · Working link · Công việc", () => {
  assert.deepEqual(CLIENTS_TABS, ["list", "client", "links", "work"]);
});

test("CEO / Admin: mọi khách, đủ tiền, mọi thao tác, mọi khối việc", () => {
  assert.equal(ceo.kind, "ceo");
  assert.ok(ceo.canEnter && ceo.seesAllClients && ceo.canSeeMoney);
  assert.deepEqual(Object.values(ceo.can), [true, true, true, true, true, true, true, true]);
  assert.equal(ceo.workAreas, null);
});

test("Quản lý kinh doanh: khách team mình, tạo / sửa / kéo Kanban / link / việc / áp mẫu; chỉ khối Client", () => {
  assert.equal(manager.kind, "manager");
  assert.equal(manager.seesAllClients, false);
  assert.ok(manager.can.createClient && manager.can.editClient && manager.can.addContact && manager.can.dragKanban);
  assert.ok(manager.can.addLink && manager.can.createTask && manager.can.applyTemplate);
  assert.deepEqual(manager.workAreas, ["CLIENTS"]);
  assert.equal(manager.canSeeMoney, false);
});

test("Staff: không tạo / sửa khách, không đầu mối, Kanban chỉ xem; thêm link, tạo việc, áp mẫu (OGS-360 mục 8), tick / kéo việc; chỉ khối Client", () => {
  assert.equal(staff.kind, "staff");
  assert.deepEqual(staff.can, {
    createClient: false,
    editClient: false,
    addContact: false,
    dragKanban: false,
    addLink: true,
    createTask: true,
    applyTemplate: true,
    editWork: true,
  });
  assert.deepEqual(staff.workAreas, ["CLIENTS"]);
});

test("Tài chính (chỉ vai Tài chính): mọi khách, đủ tiền; hồ sơ khách chỉ xem; tab Công việc tạo / sửa việc khối FIN (Anna 29/12)", () => {
  assert.equal(finance.kind, "finance");
  assert.ok(finance.canEnter && finance.seesAllClients && finance.canSeeMoney);
  assert.deepEqual(finance.can, {
    createClient: false,
    editClient: false,
    addContact: false,
    dragKanban: false,
    addLink: false,
    createTask: true,
    applyTemplate: true,
    editWork: true,
  });
  assert.deepEqual(finance.workAreas, ["FINANCE"]);
  // Tài chính & Nhân sự (không kiêm vai kinh doanh): hồ sơ khách vẫn chỉ xem (OGS-174) — quyền như chỉ vai Tài chính.
  assert.deepEqual(viewer(limited("finance", "people"), true).can, finance.can);
  assert.equal(isClientsWorkWriter(limited("finance"), false), true);
  assert.equal(isClientsWorkWriter(limited("finance", "manager"), false), true);
});

test("OGS-329 AC2: Tài chính & Nhân sự + Quản lý kinh doanh — gộp quyền: mọi khách, đủ tiền, sửa / tạo / áp mẫu, khối FIN + Client", () => {
  assert.equal(finMgr.kind, "finance");
  assert.ok(finMgr.canEnter && finMgr.seesAllClients && finMgr.canSeeMoney);
  assert.ok(Object.values(finMgr.can).every((v) => v === true), JSON.stringify(finMgr.can));
  assert.equal(finMgr.canManage, true);
  assert.deepEqual(finMgr.workAreas, ["FINANCE", "CLIENTS"]);
  assert.equal(clientsMainAction("list", finMgr, false), "createClient");
  assert.equal(clientsMainAction("client", finMgr, true), "addContact");
});

test("OGS-329: vai hiển thị — mọi vai đang giữ, vai chính đứng đầu; người dùng cũ theo nhóm vai", () => {
  const v = clientsViewerOf({ scope: limited("finance", "people", "manager"), isBot: false, canSeeMoney: true, v63Role: ["finppl", "mgr"] });
  assert.deepEqual(v.roleKeys, ["finppl", "mgr"]);
  assert.equal(v.roleKey, "finppl");
  assert.deepEqual(manager.roleKeys, ["mgr"]);
  assert.deepEqual(clientsViewerOf({ scope: limited("staff"), isBot: false, canSeeMoney: false, v63Role: "staff" }).roleKeys, ["staff"]);
});

test("ai được tạo / sửa việc ở tab Công việc: mọi vai vào được màn; bot và Nhân sự / không nhóm thì không", () => {
  assert.equal(isClientsWorkWriter({ kind: "all" }, false), true);
  assert.equal(isClientsWorkWriter(limited("manager"), false), true);
  assert.equal(isClientsWorkWriter(limited("staff"), false), true);
  assert.equal(isClientsWorkWriter(limited("finance"), true), false, "bot Tài chính");
  assert.equal(isClientsWorkWriter({ kind: "all" }, true), false, "bot");
  assert.equal(isClientsWorkWriter(limited("people"), false), false);
  assert.equal(isClientsWorkWriter(limited(), false), false);
});

test("Nhân sự / không nhóm: không vào được (403), không thao tác, không khối việc", () => {
  assert.equal(people.kind, "none");
  assert.equal(people.canEnter, false);
  assert.ok(Object.values(people.can).every((v) => v === false));
  assert.deepEqual(people.workAreas, []);
  assert.equal(viewer(limited()).canEnter, false);
  // Bot chỉ xem.
  const bot = clientsViewerOf({ scope: { kind: "all" }, isBot: true, canSeeMoney: false, v63Role: null });
  assert.ok(Object.values(bot.can).every((v) => v === false));
});

test("lọc việc theo khối: CEO mọi khối (kể cả chưa có khối); vai khác chỉ khối của mình", () => {
  assert.equal(isWorkAreaVisible(null, "PEOPLE"), true);
  assert.equal(isWorkAreaVisible(null, null), true);
  assert.equal(isWorkAreaVisible(["CLIENTS"], "CLIENTS"), true);
  assert.equal(isWorkAreaVisible(["CLIENTS"], "FINANCE"), false);
  assert.equal(isWorkAreaVisible(["FINANCE"], "FINANCE"), true);
  assert.equal(isWorkAreaVisible(["FINANCE"], null), false);
});

test("OGS-360 (Tester 29/12): việc FIN gắn khách (CLIENTS + finance_legal) thuộc khối FIN — Tài chính thấy, Quản lý / Staff không thấy", () => {
  const finance = clientsViewerOf({ scope: limited("finance"), isBot: false, canSeeMoney: true, v63Role: null });
  const staff = clientsViewerOf({ scope: limited("staff"), isBot: false, canSeeMoney: false, v63Role: null });
  // Việc Tài chính tạo ở tab Công việc: area CLIENTS + workspace finance_legal.
  assert.equal(isWorkAreaVisible(finance.workAreas, "CLIENTS", "finance_legal"), true);
  assert.equal(isWorkAreaVisible(staff.workAreas, "CLIENTS", "finance_legal"), false);
  assert.equal(isWorkAreaVisible(null, "CLIENTS", "finance_legal"), true, "CEO thấy mọi khối");
  // Việc Client thường vẫn của Quản lý / Staff, Tài chính không thấy.
  assert.equal(isWorkAreaVisible(staff.workAreas, "CLIENTS", "business"), true);
  assert.equal(isWorkAreaVisible(staff.workAreas, "CLIENTS", null), true);
  assert.equal(isWorkAreaVisible(finance.workAreas, "CLIENTS", "business"), false);
  assert.equal(isWorkAreaVisible(finance.workAreas, "CLIENTS", null), false);
  assert.equal(isWorkAreaVisible(finance.workAreas, "FINANCE", "finance_legal"), true);
});

test("workAreaWhere: điều kiện DB cùng luật isWorkAreaVisible", () => {
  assert.deepEqual(workAreaWhere(null), {});
  assert.deepEqual(workAreaWhere([]), { id: { in: [] } });
  assert.deepEqual(workAreaWhere(["FINANCE"]), {
    OR: [{ area: { in: ["FINANCE"] } }, { area: "CLIENTS", workspace: "finance_legal" }],
  });
  assert.deepEqual(workAreaWhere(["CLIENTS"]), {
    OR: [{ area: "CLIENTS", OR: [{ workspace: null }, { workspace: { not: "finance_legal" } }] }],
  });
});

test("nút chính theo tab + vai (spec mục 7)", () => {
  // Danh sách: Tạo khách chỉ CEO / Quản lý.
  assert.equal(clientsMainAction("list", ceo, false), "createClient");
  assert.equal(clientsMainAction("list", manager, false), "createClient");
  assert.equal(clientsMainAction("list", staff, false), null);
  assert.equal(clientsMainAction("list", finance, false), null);
  // Client 360: Đầu mối — ẩn với Staff, Tài chính, hoặc chưa chọn khách.
  assert.equal(clientsMainAction("client", ceo, true), "addContact");
  assert.equal(clientsMainAction("client", ceo, false), null);
  assert.equal(clientsMainAction("client", staff, true), null);
  assert.equal(clientsMainAction("client", finance, true), null);
  // Working link: ẩn với Tài chính. Công việc: Tài chính tạo việc được (Anna 29/12).
  assert.equal(clientsMainAction("links", staff, false), "addLink");
  assert.equal(clientsMainAction("links", finance, true), null);
  assert.equal(clientsMainAction("work", staff, false), "createTask");
  assert.equal(clientsMainAction("work", finance, true), "createTask");
});

test("ô Phạm vi khách hàng: khách ngoài phạm vi / không tồn tại → Tất cả (null); không tự chọn khách đầu tiên", () => {
  const rows = [{ id: "c1" }, { id: "c2" }];
  assert.deepEqual(selectedInScope(rows, "c2"), { id: "c2" });
  assert.equal(selectedInScope(rows, "c9"), null);
  assert.equal(selectedInScope(rows, null), null);
});

test("?tab= lạ / thiếu → Danh sách; ?customer= chỉ nhận dạng id; view / section / service", () => {
  assert.equal(resolveClientsTab(undefined), "list");
  assert.equal(resolveClientsTab("abc"), "list");
  assert.equal(resolveClientsTab(["client", "list"]), "client");
  assert.equal(parseClientParam("cus_123"), "cus_123");
  assert.equal(parseClientParam("../x"), null);
  assert.equal(parseClientParam(undefined), null);
  assert.equal(parseClientsListView("kanban"), "kanban");
  assert.equal(parseClientsListView("x"), "table");
  assert.equal(parseClientSection("info"), "info");
  assert.equal(parseClientSection(undefined), "overview");
  // OGS-360: ?service= mở đúng chip dịch vụ của tab Công việc; thiếu / lạ → null (dùng lựa chọn đã lưu).
  assert.equal(parseWorkChip(undefined), null);
  assert.equal(parseWorkChip("all"), "all");
  assert.equal(parseWorkChip("livestream"), "livestream");
  assert.equal(parseWorkChip(["media", "video"]), "media");
  assert.equal(parseWorkChip("other"), "other");
  assert.equal(parseWorkChip("xyz"), null);
});

test("AC2: link tab luôn có ?tab= và giữ khách đang chọn ở cả 4 tab", () => {
  for (const tab of CLIENTS_TABS) assert.equal(clientsTabHref("s1", tab, "c1"), `/spaces/s1/customers?tab=${tab}&customer=c1`);
  assert.equal(clientsTabHref("s1", "list", null), "/spaces/s1/customers?tab=list");
  assert.equal(clientsTabHref("s1", "list", "c1", { view: "kanban" }), "/spaces/s1/customers?tab=list&view=kanban&customer=c1");
  assert.equal(clientsTabHref("s1", "client", "c1", { section: "info" }), "/spaces/s1/customers?tab=client&section=info&customer=c1");
  assert.equal(clientsTabHref("s1", "work", null, { service: ALL_SERVICES }), "/spaces/s1/customers?tab=work&service=all");
  // Tham số của tab khác không đi kèm.
  assert.equal(clientsTabHref("s1", "links", "c1", { view: "kanban", section: "info", service: "media" }), "/spaces/s1/customers?tab=links&customer=c1");
  assert.equal(brandCreateHref("s1", "c1"), "/spaces/s1/customers/brands/new?customer=c1");
  assert.equal(brandCreateHref("s1"), "/spaces/s1/customers/brands/new");
});

test("bấm 1 khách ở Danh sách → Client 360 của khách đó (không mở trang Nhãn hàng)", () => {
  assert.equal(clientRowHref("s1", { id: "c1" }), "/spaces/s1/customers?tab=client&customer=c1");
});

test("AC1: bảng chuyển link cũ (spec mục 9) — giữ khách và các tham số khác", () => {
  const go = (sp: Record<string, string | string[]>) => canonicalClientsSearch(sp);
  assert.equal(go({ tab: "list", customer: "c1" }), null);
  assert.equal(go({ tab: "status", customer: "c1" }), "?tab=list&customer=c1&view=kanban");
  assert.equal(go({ tab: "overview", customer: "c1" }), "?tab=client&customer=c1");
  assert.equal(go({ tab: "info", customer: "c1" }), "?tab=client&customer=c1&section=info");
  assert.equal(go({ tab: "links", customer: "c1" }), null);
  assert.equal(go({ tab: "catalog", customer: "c1", due: "soon" }), "?tab=work&customer=c1&due=soon");
  assert.equal(go({ tab: "commerce", source: "livestream" }), "?tab=work&service=livestream");
  assert.equal(go({ tab: "commerce" }), "?tab=work&service=all");
  assert.equal(go({ tab: "commerce", source: "abc" }), "?tab=work&service=all");
  // Tab lạ → Danh sách; thiếu tab → giữ nguyên (= Danh sách); tab mới → giữ nguyên.
  assert.equal(go({ tab: "abc", customer: "c1" }), "?tab=list&customer=c1");
  assert.equal(go({}), null);
  assert.equal(go({ customer: "c1" }), null);
  for (const tab of CLIENTS_TABS) assert.equal(go({ tab }), null, tab);
  // Nhiều ?tab= → giữ 1.
  assert.equal(go({ tab: ["client", "list"] }), "?tab=client");
});

test("AC1: link cũ /customers/<id>(?tab=…) → như bảng trên kèm customer=<id>; không có tab → Client 360", () => {
  assert.equal(legacyProfileHref("s1", "c1"), "/spaces/s1/customers?customer=c1&tab=client");
  assert.equal(legacyProfileHref("s1", "c1", { tab: "overview" }), "/spaces/s1/customers?tab=client&customer=c1");
  assert.equal(legacyProfileHref("s1", "c1", { tab: "info" }), "/spaces/s1/customers?tab=client&customer=c1&section=info");
  assert.equal(legacyProfileHref("s1", "c1", { tab: ["catalog"] }), "/spaces/s1/customers?tab=work&customer=c1");
  assert.equal(legacyProfileHref("s1", "c1", { tab: "commerce", source: "media" }), "/spaces/s1/customers?tab=work&customer=c1&service=media");
  assert.equal(legacyProfileHref("s1", "c1", { tab: "status" }), "/spaces/s1/customers?tab=list&customer=c1&view=kanban");
  assert.equal(legacyProfileHref("s1", "c1", { tab: "links" }), "/spaces/s1/customers?tab=links&customer=c1");
  // Tab của hồ sơ 5 tab cũ (deals, finance…) → Client 360 của khách đó.
  assert.equal(legacyProfileHref("s1", "c1", { tab: "deals", deal: "d1" }), "/spaces/s1/customers?tab=client&deal=d1&customer=c1");
  // Khách trên đường dẫn thắng ?customer= lạ.
  assert.equal(legacyProfileHref("s1", "c1", { customer: "c9" }), "/spaces/s1/customers?customer=c1&tab=client");
});

test("tab Công việc · Vận hành thương mại theo nguồn; Áp mẫu việc theo nguồn", () => {
  assert.equal(commerceTabHref("s1", null), "/spaces/s1/customers?tab=work&service=all");
  assert.equal(commerceTabHref("s1", "livestream", "c1"), "/spaces/s1/customers?tab=work&service=livestream&customer=c1");
  assert.equal(applyTemplateHref("s1", "ecommerce"), "/spaces/s1/customers/apply-template?source=ecommerce");
});

test("đường dẫn ẩn breadcrumb / thanh tab cũ / tiêu đề khung", () => {
  assert.ok(isClientsScreenPath("/spaces/s1/customers"));
  assert.ok(isClientsScreenPath("/spaces/s1/customers/new"));
  assert.ok(isClientsScreenPath("/spaces/s1/customers/brands/new"));
  assert.ok(isClientsScreenPath("/spaces/s1/customers/apply-template"));
  assert.equal(isClientsScreenPath("/spaces/s1/customers/c1"), false);
  assert.ok(isClientsStudioPath("/spaces/s1/customers"));
  assert.equal(isClientsStudioPath("/spaces/s1/customers/new"), false);
  assert.ok(isClientsAreaPath("/spaces/s1/customers/c1/brands/b1"));
  assert.equal(isClientsAreaPath("/spaces/s1/customers-x"), false);
  assert.equal(isClientsAreaPath("/spaces/s1/pipeline"), false);
});

test("tìm không dấu theo tên, mã, PIC; xếp theo mã CUS tăng dần, chưa có mã cuối", () => {
  const row = { name: "Công ty Thắng Lợi", code: "CUS012", picName: "Đức Anh" };
  assert.ok(matchesClientSearch(row, "thang loi"));
  assert.ok(matchesClientSearch(row, "cus012"));
  assert.ok(matchesClientSearch(row, "duc"));
  assert.ok(matchesClientSearch(row, "  "));
  assert.equal(matchesClientSearch(row, "xyz"), false);
  const sorted = [
    { name: "B", code: null },
    { name: "C", code: "CUS010" },
    { name: "A", code: "CUS002" },
  ].sort(compareClientRows);
  assert.deepEqual(
    sorted.map((r) => r.name),
    ["A", "C", "B"],
  );
});

test("tag: Tạm hoãn chấm cam, Đã hủy chấm đỏ, Đang đàm phán HĐ / đang ký / review HĐ chấm xám, còn lại nền xám", () => {
  assert.equal(clientStatusTone("PAUSED"), "orange");
  assert.equal(clientStatusTone("CANCELLED"), "red");
  assert.equal(clientStatusTone("NEGOTIATING"), "gray");
  assert.equal(clientStatusTone("ACTIVE"), "plain");
  assert.equal(contractStatusTone("AWAITING_SIGNATURE"), "gray");
  assert.equal(contractStatusTone("REVIEW"), "gray");
  assert.equal(contractStatusTone("PAUSED"), "orange");
  assert.equal(contractStatusTone("CANCELLED"), "red");
  assert.equal(contractStatusTone("IN_PROGRESS"), "plain");
  assert.equal(contractStatusTone(null), "plain");
});

test("AC9: Đang đàm phán HĐ tính vào Đang theo dõi; cột Trạng thái xếp giữa Đang chào dịch vụ và Đang hoạt động", () => {
  const rows = [
    { name: "A", code: "CUS001", status: "ACTIVE" as const, pic: null },
    { name: "B", code: "CUS002", status: "NEGOTIATING" as const, pic: null },
    { name: "C", code: "CUS003", status: "PITCHING" as const, pic: null },
  ];
  assert.equal(filterClientRows(rows, { query: "", status: DEFAULT_CLIENT_LIST_STATUS }).length, 3);
  assert.deepEqual(filterClientRows(rows, { query: "", status: "NEGOTIATING" }).map((r) => r.code), ["CUS002"]);
  assert.equal(parseClientListStatus("NEGOTIATING"), "NEGOTIATING");
  assert.deepEqual(sortClientRows(rows, { key: "status", dir: "asc" }).map((r) => r.status), ["PITCHING", "NEGOTIATING", "ACTIVE"]);
});

test("OGS-264: lọc Trạng thái dùng chung với ô Tìm; đang lọc khi có tìm hoặc có trạng thái", () => {
  const rows = [
    { name: "Thắng Lợi", code: "CUS001", status: "ACTIVE" as const, pic: { id: "p1", name: "Đức Anh" } },
    { name: "Thành Công", code: "CUS002", status: "PAUSED" as const, pic: null },
    { name: "Bình Minh", code: "CUS003", status: "ACTIVE" as const, pic: { id: "p2", name: "Lan" } },
  ];
  assert.equal(filterClientRows(rows, { query: "", status: "" }).length, 3);
  assert.deepEqual(filterClientRows(rows, { query: "", status: "ACTIVE" }).map((r) => r.code), ["CUS001", "CUS003"]);
  assert.deepEqual(filterClientRows(rows, { query: "th", status: "ACTIVE" }).map((r) => r.code), ["CUS001"]);
  assert.deepEqual(filterClientRows(rows, { query: "binh", status: "PAUSED" }), []);
  assert.deepEqual(filterClientRows(rows, { query: "", status: "CANCELLED" }), []);
  assert.equal(isClientListFiltered({ query: "  ", status: "" }), false);
  assert.equal(isClientListFiltered({ query: "a", status: "" }), true);
  assert.equal(isClientListFiltered({ query: "", status: "INACTIVE" }), true);
});

test("OGS-299: ô Trạng thái mặc định Đang theo dõi — ẩn Ngưng hoạt động / Đã hủy; Tất cả hiện đủ", () => {
  const rows = [
    { name: "A", code: "CUS001", status: "INACTIVE" as const, pic: null },
    { name: "B", code: "CUS002", status: "ACTIVE" as const, pic: null },
    { name: "C", code: "CUS003", status: "CANCELLED" as const, pic: null },
    { name: "D", code: "CUS004", status: "PAUSED" as const, pic: null },
    { name: "E", code: "CUS005", status: "PITCHING" as const, pic: null },
  ];
  assert.equal(DEFAULT_CLIENT_LIST_STATUS, "tracking");
  assert.deepEqual(filterClientRows(rows, { query: "", status: DEFAULT_CLIENT_LIST_STATUS }).map((r) => r.code), ["CUS002", "CUS004", "CUS005"]);
  assert.equal(filterClientRows(rows, { query: "", status: "" }).length, 5);
  assert.deepEqual(filterClientRows(rows, { query: "", status: "INACTIVE" }).map((r) => r.code), ["CUS001"]);
  // Đang theo dõi tính là đang lọc (dòng "đang hiện n", Xuất Excel chỉ các khách đang hiện).
  assert.equal(isClientListFiltered({ query: "", status: "tracking" }), true);
  assert.equal(parseClientListStatus("tracking"), "tracking");
  assert.equal(parseClientListStatus("PAUSED"), "PAUSED");
  assert.equal(parseClientListStatus("la"), "");
  assert.equal(parseClientListStatus(""), "");
  // Chưa bấm cột nào: Ngưng hoạt động / Đã hủy xếp cuối, mỗi nhóm theo mã CUS.
  assert.deepEqual(sortClientRows(rows, null).map((r) => r.code), ["CUS002", "CUS004", "CUS005", "CUS001", "CUS003"]);
});

test("OGS-299: bấm tiêu đề cột — lần 1 tăng, lần 2 giảm; ô trống (không PIC / không ngành) luôn cuối", () => {
  assert.deepEqual(nextClientSort(null, "name"), { key: "name", dir: "asc" });
  assert.deepEqual(nextClientSort({ key: "name", dir: "asc" }, "name"), { key: "name", dir: "desc" });
  assert.deepEqual(nextClientSort({ key: "name", dir: "desc" }, "name"), { key: "name", dir: "asc" });
  assert.deepEqual(nextClientSort({ key: "name", dir: "desc" }, "pic"), { key: "pic", dir: "asc" });
  const rows = [
    { name: "Bình Minh", code: "CUS001", status: "CANCELLED" as const, pic: { id: "p1", name: "Lan" }, industries: [], brandCount: 2, runningProjectCount: 0 },
    { name: "an phát", code: "CUS002", status: "ACTIVE" as const, pic: null, industries: ["FMCG"], brandCount: 0, runningProjectCount: 3 },
    { name: "Đông Á", code: "CUS003", status: "PITCHING" as const, pic: { id: "p2", name: "Anh" }, industries: ["Bán lẻ", "FMCG"], brandCount: 1, runningProjectCount: 1 },
  ];
  const codes = (sort: Parameters<typeof sortClientRows>[1]) => sortClientRows(rows, sort).map((r) => r.code);
  assert.deepEqual(codes({ key: "name", dir: "asc" }), ["CUS002", "CUS001", "CUS003"]);
  assert.deepEqual(codes({ key: "name", dir: "desc" }), ["CUS003", "CUS001", "CUS002"]);
  // Trạng thái theo thứ tự Đang chào dịch vụ → Đang hoạt động → … → Đã hủy.
  assert.deepEqual(codes({ key: "status", dir: "asc" }), ["CUS003", "CUS002", "CUS001"]);
  assert.deepEqual(codes({ key: "status", dir: "desc" }), ["CUS001", "CUS002", "CUS003"]);
  assert.deepEqual(codes({ key: "pic", dir: "asc" }), ["CUS003", "CUS001", "CUS002"]);
  assert.deepEqual(codes({ key: "pic", dir: "desc" }), ["CUS001", "CUS003", "CUS002"]);
  assert.deepEqual(codes({ key: "industry", dir: "asc" }), ["CUS003", "CUS002", "CUS001"]);
  assert.deepEqual(codes({ key: "brands", dir: "desc" }), ["CUS001", "CUS003", "CUS002"]);
  assert.deepEqual(codes({ key: "projects", dir: "asc" }), ["CUS001", "CUS003", "CUS002"]);
  // Không đổi mảng gốc.
  assert.deepEqual(rows.map((r) => r.code), ["CUS001", "CUS002", "CUS003"]);
});

test("OGS-358: link tab Công việc lọc sẵn trạng thái (?status=) — chỉ Danh mục việc; giá trị lạ bỏ qua", () => {
  assert.equal(clientsTabHref("sp", "work", "c1", { status: "IN_PROGRESS" }), "/spaces/sp/customers?tab=work&status=IN_PROGRESS&customer=c1");
  // Vận hành thương mại không nhận lọc trạng thái; tab khác bỏ qua.
  assert.equal(clientsTabHref("sp", "work", "c1", { service: "all", status: "DONE" }), "/spaces/sp/customers?tab=work&service=all&customer=c1");
  assert.equal(clientsTabHref("sp", "client", "c1", { status: "DONE" }), "/spaces/sp/customers?tab=client&customer=c1");
  assert.equal(parseWorkStatusParam("BLOCKED"), "BLOCKED");
  assert.equal(parseWorkStatusParam(["DONE", "TODO"]), "DONE");
  assert.equal(parseWorkStatusParam("xx"), null);
  assert.equal(parseWorkStatusParam(undefined), null);
});

// ---------- OGS-398: khối "Tài chính khách hàng" của Client 360 — chỉ vai thật CEO / Tài chính ----------

/** Người xem dựng như máy chủ: phạm vi từ key role (workViewScopeOf) + quyền tiền (money.collected.view) + key role cho luật OGS-398. */
const viewerOfRoles = (roleKeys: string[], opts: { isAdmin?: boolean; canSeeMoney?: boolean; v63Role?: V63Role | null } = {}) =>
  clientsViewerOf({
    scope: workViewScopeOf({ userId: "u1", isAdmin: opts.isAdmin ?? false, isBot: false, roleKeys, teamId: "t1", managedTeamIds: [] }),
    isBot: false,
    canSeeMoney: opts.canSeeMoney ?? false,
    v63Role: opts.v63Role ?? null,
    roleKeys,
  });

test("OGS-398 AC1: Quản lý kinh doanh / Commercial Staff không thấy khối Tài chính khách hàng — kể cả khi bị bật nhầm quyền xem tiền", () => {
  for (const key of ["v63_mgr", "v63_staff"]) {
    const v = viewerOfRoles([key], { canSeeMoney: true });
    assert.equal(v.canEnter, true, key);
    assert.equal(v.canSeeClientFinance, false, key);
  }
  // Vai cũ đã bỏ (salesops → Quản lý kinh doanh) cũng không thấy.
  assert.equal(viewerOfRoles(["v63_salesops"], { canSeeMoney: true }).canSeeClientFinance, false);
});

test("OGS-398 AC2: Tài chính, Tài chính & Nhân sự, CEO thấy khối Tài chính khách hàng", () => {
  assert.equal(viewerOfRoles(["v63_fin"], { canSeeMoney: true }).canSeeClientFinance, true, "Tài chính");
  assert.equal(viewerOfRoles(["v63_finppl"], { canSeeMoney: true }).canSeeClientFinance, true, "Tài chính & Nhân sự");
  assert.equal(viewerOfRoles(["v63_ceo"], { canSeeMoney: true }).canSeeClientFinance, true, "CEO");
  // Không phụ thuộc quyền money.collected.view — chỉ xét vai.
  assert.equal(viewerOfRoles(["v63_fin"], { canSeeMoney: false }).canSeeClientFinance, true);
});

test("OGS-398 AC3: nhiều vai (Quản lý kinh doanh + Tài chính, Staff + CEO) → có 1 vai CEO / Tài chính là thấy", () => {
  assert.equal(viewerOfRoles(["v63_mgr", "v63_fin"]).canSeeClientFinance, true);
  assert.equal(viewerOfRoles(["v63_staff", "v63_finppl"]).canSeeClientFinance, true);
  assert.equal(viewerOfRoles(["v63_staff", "v63_ceo"]).canSeeClientFinance, true);
  assert.equal(viewerOfRoles(["v63_mgr", "v63_staff"], { canSeeMoney: true }).canSeeClientFinance, false);
});

test("OGS-398 AC4: Admin không có vai CEO / Tài chính → không thấy (dù được tính như CEO ở phạm vi xem và có mọi quyền)", () => {
  const admin = viewerOfRoles(["admin"], { isAdmin: true, canSeeMoney: true });
  assert.equal(admin.kind, "ceo");
  assert.equal(admin.canSeeMoney, true, "khối Tổng quan danh mục giữ luật cũ");
  assert.equal(admin.canSeeClientFinance, false);
  assert.equal(viewerOfRoles(["admin", "v63_mgr"], { isAdmin: true, canSeeMoney: true }).canSeeClientFinance, false, "Admin + Quản lý");
  assert.equal(viewerOfRoles(["admin", "v63_ceo"], { isAdmin: true, canSeeMoney: true }).canSeeClientFinance, true, "Admin + CEO");
});

test("OGS-398: cột vai V6.3 cũng tính; bot, Nhân sự, thiếu key role → không thấy", () => {
  assert.equal(canSeeClientFinance({ roleKeys: [], v63Role: "finppl", isBot: false }), true);
  assert.equal(canSeeClientFinance({ roleKeys: [], v63Role: "ceo", isBot: false }), true);
  assert.equal(canSeeClientFinance({ roleKeys: [], v63Role: "mgr", isBot: false }), false);
  // OGS-329: danh sách vai V6.3 — có 1 vai Tài chính / CEO là thấy.
  assert.equal(canSeeClientFinance({ roleKeys: [], v63Role: ["mgr", "finppl"], isBot: false }), true);
  assert.equal(canSeeClientFinance({ roleKeys: [], v63Role: ["mgr", "staff"], isBot: false }), false);
  assert.equal(canSeeClientFinance({ roleKeys: ["v63_ceo"], v63Role: "ceo", isBot: true }), false, "bot");
  assert.equal(viewerOfRoles(["v63_ppl"]).canSeeClientFinance, false, "Nhân sự không vào được màn");
  // Chỗ gọi quên truyền roleKeys → đóng (không thấy).
  assert.equal(clientsViewerOf({ scope: { kind: "all" }, isBot: false, canSeeMoney: true, v63Role: null }).canSeeClientFinance, false);
});

test("OGS-398 nối dây: máy chủ truyền key role được gán vào clientsViewerOf; Client 360 dùng canSeeClientFinance", () => {
  const read = (f: string) => readFileSync(join(__dirname, "..", "..", "..", f), "utf8");
  const server = read("src/lib/crm/clients-screen-server.ts");
  assert.match(server, /roleKeys: user\?\.roleAssignments\.map\(\(a\) => a\.role\.key\) \?\? \[\]/);
  const c360 = read("src/lib/crm/client-360-server.ts");
  assert.doesNotMatch(c360, /viewer\.canSeeMoney/);
  assert.match(c360, /finance: viewer\.canSeeClientFinance \? /);
});
