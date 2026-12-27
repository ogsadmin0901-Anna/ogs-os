import { test } from "node:test";
import assert from "node:assert/strict";
import type { ViewGroup, WorkViewScope } from "@/lib/tasks/work-view-model";
import {
  brandCreateHref,
  clientRowHref,
  clientStatusTone,
  clientsTabHref,
  applyTemplateHref,
  clientsViewerOf,
  commerceTabHref,
  compareClientRows,
  contractStatusTone,
  hiddenTabRequested,
  isClientsAreaPath,
  isClientsScreenPath,
  legacyProfileHref,
  matchesClientSearch,
  filterClientRows,
  isClientListFiltered,
  parseClientParam,
  resolveClientsTab,
  visibleClientsTabs,
  DEFAULT_CLIENT_LIST_STATUS,
  nextClientSort,
  parseClientListStatus,
  sortClientRows,
} from "./clients-screen-model";

// OGS-247 — màn Khách hàng V6.3: vai → tab / quyền, link tab giữ khách đang chọn, tìm / xếp dòng, kiểu tag.

const limited = (...groups: ViewGroup[]): WorkViewScope => ({ kind: "limited", userId: "u1", groups, clientTeamIds: ["t1"], internalTeamIds: [], ownTeamId: "t1" });
const viewer = (scope: WorkViewScope, canSeeMoney = false) => clientsViewerOf({ scope, isBot: false, canSeeMoney, v63Role: null });

test("CEO: mọi khách, 7 tab (OGS-271 thêm Working link), tạo được", () => {
  const v = viewer({ kind: "all" }, true);
  assert.equal(v.kind, "ceo");
  assert.equal(v.roleKey, "ceo");
  assert.ok(v.seesAllClients && v.canCreate && v.canManage && v.canSeeMoney);
  assert.deepEqual(visibleClientsTabs(v), ["list", "status", "overview", "info", "links", "catalog", "commerce"]);
});

test("Finance: mọi khách, chỉ xem, 6 tab — mở thẳng Vận hành thương mại → Tổng quan", () => {
  const v = viewer(limited("finance", "manager"), true);
  assert.equal(v.kind, "finance");
  assert.equal(v.roleKey, "fin");
  assert.ok(v.seesAllClients);
  assert.equal(v.canCreate, false);
  assert.equal(v.canManage, false);
  const tabs = visibleClientsTabs(v);
  assert.deepEqual(tabs, ["list", "status", "overview", "info", "links", "catalog"]);
  assert.equal(resolveClientsTab("commerce", tabs), "overview");
});

test("Commercial Manager / Staff: khách đội mình, 7 tab; chỉ Manager tạo được", () => {
  const m = viewer(limited("manager"));
  const s = viewer(limited("staff"));
  assert.equal(m.kind, "manager");
  assert.equal(s.kind, "staff");
  assert.equal(m.seesAllClients || s.seesAllClients, false);
  assert.ok(m.canCreate && m.canManage);
  assert.equal(s.canCreate, false);
  assert.equal(s.canManage, false);
  assert.equal(visibleClientsTabs(m).length, 7);
  assert.equal(visibleClientsTabs(s).length, 7);
});

test("People / bot không tạo; People không có tab nào", () => {
  const p = viewer(limited("people"));
  assert.equal(p.kind, "none");
  assert.deepEqual(visibleClientsTabs(p), []);
  assert.equal(clientsViewerOf({ scope: { kind: "all" }, isBot: true, canSeeMoney: false, v63Role: null }).canCreate, false);
});

test("?tab= lạ / thiếu → Danh sách; ?customer= chỉ nhận dạng id", () => {
  const all = visibleClientsTabs(viewer({ kind: "all" }));
  assert.equal(resolveClientsTab(undefined, all), "list");
  assert.equal(resolveClientsTab("abc", all), "list");
  assert.equal(resolveClientsTab(["overview", "list"], all), "overview");
  assert.equal(parseClientParam("cus_123"), "cus_123");
  assert.equal(parseClientParam("../x"), null);
  assert.equal(parseClientParam(undefined), null);
});

test("link tab: Danh sách không ?tab; khách đang chọn chỉ đi kèm Tổng quan / Thông tin / Danh mục việc", () => {
  assert.equal(clientsTabHref("s1", "list", "c1"), "/spaces/s1/customers");
  assert.equal(clientsTabHref("s1", "overview", "c1"), "/spaces/s1/customers?tab=overview&customer=c1");
  assert.equal(clientsTabHref("s1", "info", "c1"), "/spaces/s1/customers?tab=info&customer=c1");
  assert.equal(clientsTabHref("s1", "catalog", "c1"), "/spaces/s1/customers?tab=catalog&customer=c1");
  // OGS-271: tab Working link cũng giữ khách đang chọn.
  assert.equal(clientsTabHref("s1", "links", "c1"), "/spaces/s1/customers?tab=links&customer=c1");
  assert.equal(clientsTabHref("s1", "status", "c1"), "/spaces/s1/customers?tab=status");
  assert.equal(clientsTabHref("s1", "commerce", "c1"), "/spaces/s1/customers?tab=commerce");
  assert.equal(brandCreateHref("s1", "c1"), "/spaces/s1/customers/brands/new?customer=c1");
  assert.equal(brandCreateHref("s1"), "/spaces/s1/customers/brands/new");
});

test("bấm dòng khách: trang Nhãn hàng đầu tiên, chưa có nhãn → Tổng quan của khách", () => {
  assert.equal(clientRowHref("s1", { id: "c1", firstBrandId: "b1" }), "/spaces/s1/customers/c1/brands/b1");
  assert.equal(clientRowHref("s1", { id: "c1", firstBrandId: null }), "/spaces/s1/customers?tab=overview&customer=c1");
});

test("đường dẫn ẩn breadcrumb / thanh tab cũ", () => {
  assert.ok(isClientsScreenPath("/spaces/s1/customers"));
  assert.ok(isClientsScreenPath("/spaces/s1/customers/new"));
  assert.ok(isClientsScreenPath("/spaces/s1/customers/brands/new"));
  assert.ok(isClientsScreenPath("/spaces/s1/customers/apply-template"));
  assert.equal(isClientsScreenPath("/spaces/s1/customers/c1"), false);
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

test("tag: Tạm hoãn chấm cam, Đã hủy chấm đỏ, đang ký / review HĐ chấm xám, còn lại nền xám", () => {
  assert.equal(clientStatusTone("PAUSED"), "orange");
  assert.equal(clientStatusTone("CANCELLED"), "red");
  assert.equal(clientStatusTone("ACTIVE"), "plain");
  assert.equal(contractStatusTone("AWAITING_SIGNATURE"), "gray");
  assert.equal(contractStatusTone("REVIEW"), "gray");
  assert.equal(contractStatusTone("PAUSED"), "orange");
  assert.equal(contractStatusTone("CANCELLED"), "red");
  assert.equal(contractStatusTone("IN_PROGRESS"), "plain");
  assert.equal(contractStatusTone(null), "plain");
});

test("AC7 / G6: link cũ hồ sơ khách → tab Tổng quan chọn sẵn khách; ?tab=info / catalog / commerce cũ → đúng tab mới", () => {
  assert.equal(legacyProfileHref("s1", "c1"), "/spaces/s1/customers?tab=overview&customer=c1");
  assert.equal(legacyProfileHref("s1", "c1", "overview"), "/spaces/s1/customers?tab=overview&customer=c1");
  assert.equal(legacyProfileHref("s1", "c1", "deals"), "/spaces/s1/customers?tab=overview&customer=c1");
  assert.equal(legacyProfileHref("s1", "c1", "info"), "/spaces/s1/customers?tab=info&customer=c1");
  assert.equal(legacyProfileHref("s1", "c1", ["catalog"]), "/spaces/s1/customers?tab=catalog&customer=c1");
  assert.equal(legacyProfileHref("s1", "c1", "commerce"), "/spaces/s1/customers?tab=commerce");
});

test("AC4: Finance mở thẳng ?tab=commerce → phải đổi URL về Tổng quan; tab lạ / tab được thấy thì không", () => {
  const fin = visibleClientsTabs(viewer(limited("finance"), true));
  const ceo = visibleClientsTabs(viewer({ kind: "all" }, true));
  assert.equal(hiddenTabRequested("commerce", fin), true);
  assert.equal(hiddenTabRequested("commerce", ceo), false);
  assert.equal(hiddenTabRequested("abc", fin), false);
  assert.equal(hiddenTabRequested(undefined, fin), false);
});

test("tab Vận hành thương mại: tab con theo nguồn trên URL; Áp mẫu việc theo nguồn", () => {
  assert.equal(commerceTabHref("s1", null), "/spaces/s1/customers?tab=commerce");
  assert.equal(commerceTabHref("s1", "livestream"), "/spaces/s1/customers?tab=commerce&source=livestream");
  assert.equal(clientsTabHref("s1", "overview", "c1", "livestream"), "/spaces/s1/customers?tab=overview&customer=c1");
  assert.equal(applyTemplateHref("s1", "ecommerce"), "/spaces/s1/customers/apply-template?source=ecommerce");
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
  // Trạng thái theo thứ tự Đang chào → Đang hoạt động → … → Đã hủy.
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
