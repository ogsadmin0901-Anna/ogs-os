// node:test — chạy: npx tsx --test src/lib/space-work-filter.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { EMPTY_BACKLOG_FILTERS } from "@/lib/backlog-filter";
import {
  activeWorkPreset,
  applyWorkPreset,
  countPanelFilters,
  discoveryRedirectHref,
  groupWorkByProject,
  isProjectSpaceType,
  legacyWorkRedirect,
  normalizeLegacyWorkParams,
  pickReleaseForRedirect,
  pickSharedParams,
  releasesRedirectHref,
  searchRedirectHref,
  sprintsRedirectHref,
  timelineFiltersFromSearch,
  timelineFiltersToSearch,
  timelineRedirectHref,
  withSharedParams,
  NO_PROJECT_GROUP,
} from "@/lib/space-work-filter";

test("isProjectSpaceType: CRM và HR & FIN giữ bộ tab cũ, còn lại là space Dự án", () => {
  assert.equal(isProjectSpaceType("SCRUM"), true);
  assert.equal(isProjectSpaceType("KANBAN"), true);
  assert.equal(isProjectSpaceType("CRM"), false);
  assert.equal(isProjectSpaceType("HR_FIN"), false);
  assert.equal(isProjectSpaceType(null), false);
});

test("chuyển tab mang theo đúng tham số lọc chung, bỏ tham số riêng của trang", () => {
  const search = "?view=board&q=báo%20cáo&manager=me&sprint=s1&foo=1&project=p1&due=today";
  assert.equal(pickSharedParams(search).toString(), "q=b%C3%A1o+c%C3%A1o&manager=me&sprint=s1&project=p1&due=today");
  assert.equal(withSharedParams("/spaces/A/board", search), "/spaces/A/board?q=b%C3%A1o+c%C3%A1o&manager=me&sprint=s1&project=p1&due=today");
  assert.equal(withSharedParams("/spaces/A", "?view=board"), "/spaces/A");
  assert.equal(withSharedParams("/spaces/A", ""), "/spaces/A");
});

test("link cũ: ?scope / ?pic / ?member / ?search đổi sang tham số mới; không có tham số cũ → null", () => {
  assert.equal(normalizeLegacyWorkParams({ q: "x", manager: "me" }), null);
  assert.equal(normalizeLegacyWorkParams({ scope: "mine" })?.toString(), "manager=me");
  assert.equal(normalizeLegacyWorkParams({ scope: "all", q: "a" })?.toString(), "q=a");
  // Link đã có lọc Người phụ trách → giữ, không đè.
  assert.equal(normalizeLegacyWorkParams({ scope: "mine", manager: "u2" })?.toString(), "manager=u2");
  assert.equal(normalizeLegacyWorkParams({ pic: "u1,none" })?.toString(), "assignee=u1%2Cnone");
  assert.equal(normalizeLegacyWorkParams({ member: "u3" })?.toString(), "assignee=u3");
  assert.equal(normalizeLegacyWorkParams({ pic: "u1", member: "u3" })?.toString(), "assignee=u1");
  assert.equal(normalizeLegacyWorkParams({ search: "hợp đồng" })?.get("q"), "hợp đồng");
  assert.equal(normalizeLegacyWorkParams({ groupBy: "customer", customer: "c1", service: "s1", project: "p1" })?.toString(), "project=p1");
  assert.equal(legacyWorkRedirect("/spaces/A/board", { scope: "mine", project: "p1" }), "/spaces/A/board?project=p1&manager=me");
  assert.equal(legacyWorkRedirect("/spaces/A/board", { project: "p1" }), null);
});

test("trang cũ đã ẩn → tab mới (G4)", () => {
  // Tìm kiếm → Danh sách, giữ chữ đang tìm.
  assert.equal(searchRedirectHref("A", { q: "lỗi đăng nhập" }), "/spaces/A?q=l%E1%BB%97i+%C4%91%C4%83ng+nh%E1%BA%ADp");
  assert.equal(searchRedirectHref("A", { query: "abc" }), "/spaces/A?q=abc");
  assert.equal(searchRedirectHref("A", {}), "/spaces/A");
  // Sprint → Danh sách lọc sprint đang chạy; link có sẵn ?sprint= thì giữ; không có sprint chạy → không lọc.
  assert.equal(sprintsRedirectHref("A", {}, "s9"), "/spaces/A?sprint=s9");
  assert.equal(sprintsRedirectHref("A", { sprint: "s1" }, "s9"), "/spaces/A?sprint=s1");
  assert.equal(sprintsRedirectHref("A", {}, null), "/spaces/A");
  // Bản phát hành → Danh sách lọc Phiên bản.
  assert.equal(releasesRedirectHref("A", {}, "r1"), "/spaces/A?version=r1");
  assert.equal(releasesRedirectHref("A", { version: "r2" }, "r1"), "/spaces/A?version=r2");
  // Khám phá → Danh sách; link vào 1 mục / nhóm việc của Khám phá giữ trang cũ.
  assert.equal(discoveryRedirectHref("A", { manager: "me" }), "/spaces/A?manager=me");
  assert.equal(discoveryRedirectHref("A", { state: "next" }), null);
  assert.equal(discoveryRedirectHref("A", { epic: "e1" }), null);
  assert.equal(discoveryRedirectHref("A", { discussion: "d1" }), null);
  // Dòng thời gian (Scrum) → Lộ trình, giữ lọc chung, đổi tham số cũ.
  assert.equal(timelineRedirectHref("A", { project: "p1", scope: "mine", zoom: "q" }), "/spaces/A/roadmap?manager=me&project=p1");
});

test("pickReleaseForRedirect: phiên bản đang làm trước, rồi sắp phát hành gần nhất; đã phát hành / lưu trữ bỏ qua", () => {
  assert.equal(pickReleaseForRedirect([]), null);
  assert.equal(pickReleaseForRedirect([{ id: "a", status: "RELEASED" }, { id: "b", status: "ARCHIVED" }]), null);
  assert.equal(pickReleaseForRedirect([
    { id: "p2", status: "PLANNING", releaseDate: "2027-03-01" },
    { id: "p1", status: "PLANNING", releaseDate: "2027-01-01" },
  ]), "p1");
  assert.equal(pickReleaseForRedirect([
    { id: "p1", status: "PLANNING", releaseDate: "2027-01-01" },
    { id: "i1", status: "IN_PROGRESS", releaseDate: null },
  ]), "i1");
});

test("chip Tất cả · Hôm nay · Của tôi · Trễ hạn — chọn 1 trong 4", () => {
  const me = "u-me";
  const base = { ...EMPTY_BACKLOG_FILTERS, workTypeId: "t1" };
  assert.equal(activeWorkPreset(base, me), "all");
  const mine = applyWorkPreset(base, "mine", me);
  assert.deepEqual(mine.managers, [me]);
  assert.equal(activeWorkPreset(mine, me), "mine");
  const today = applyWorkPreset(mine, "today", me);
  assert.equal(today.due, "today");
  assert.deepEqual(today.managers, []);
  assert.equal(activeWorkPreset(today, me), "today");
  const overdue = applyWorkPreset(today, "overdue", me);
  assert.equal(activeWorkPreset(overdue, me), "overdue");
  const all = applyWorkPreset(overdue, "all", me);
  assert.equal(all.due, "");
  assert.equal(all.workTypeId, "t1"); // bộ lọc trong nút Lọc giữ nguyên
  // Người phụ trách chọn trong nút Lọc (người khác) không bị chip xoá.
  const other = { ...base, managers: ["u2"] };
  assert.deepEqual(applyWorkPreset(other, "today", me).managers, ["u2"]);
  assert.equal(activeWorkPreset(other, me), "all");
});

test("countPanelFilters: không tính ô tìm, chip hạn và Của tôi", () => {
  const me = "u-me";
  assert.equal(countPanelFilters({ ...EMPTY_BACKLOG_FILTERS, query: "a", due: "today", managers: [me] }, me), 0);
  assert.equal(countPanelFilters({ ...EMPTY_BACKLOG_FILTERS, managers: ["u2"], sprintId: "s1", projectId: "p1" }, me), 3);
});

test("groupWorkByProject: theo thứ tự dự án, Chưa có dự án ở cuối, ẩn khi đang lọc 1 dự án", () => {
  const projects = [
    { id: "p1", name: "Dự án A", epicIds: ["e1"] },
    { id: "p2", name: "Dự án B", epicIds: ["e2", "e3"] },
    { id: "p3", name: "Dự án trống", epicIds: [] },
  ];
  const items = [
    { id: "x", parent: null },
    { id: "a", parent: { id: "e3" } },
    { id: "b", parent: { id: "e1" } },
    { id: "c", parent: { id: "e9" } },
  ];
  const groups = groupWorkByProject(items, projects);
  assert.deepEqual(groups.map((g) => [g.id, g.items.map((i) => i.id)]), [["p1", ["b"]], ["p2", ["a"]], [NO_PROJECT_GROUP, ["x", "c"]]]);
  assert.equal(groups.at(-1)?.name, null);
  assert.deepEqual(groupWorkByProject(items, projects, true).map((g) => g.id), ["p1", "p2"]);
});

test("Lộ trình (Dòng thời gian cũ) đọc / ghi đúng tham số lọc chung", () => {
  const f = timelineFiltersFromSearch("?q=abc&assignee=me,u2&product=p1,none&epic=e1&type=t1&project=x", "u-me");
  assert.deepEqual(f, { search: "abc", epic: "e1", assignee: "u-me", product: "p1", workType: "t1" });
  assert.deepEqual(timelineFiltersFromSearch("", "u-me"), { search: "", epic: "all", assignee: "all", product: "all", workType: "all" });
  assert.equal(timelineFiltersToSearch("?project=x&q=old", { search: "", epic: "all", assignee: "u-me", product: "all", workType: "t1" }, "u-me"), "?project=x&assignee=me&type=t1");
  assert.equal(timelineFiltersToSearch("?assignee=u2", { search: "", epic: "all", assignee: "all", product: "all", workType: "all" }, null), "");
});

test("Lộ trình không thu lọc nhiều giá trị về 1 giá trị khi chưa đổi ô đó (review OGS-284)", () => {
  const me = "u-me";
  for (const search of ["?assignee=a,b&product=p1,p2", "?assignee=me,none&product=none,p1&q=abc&type=t1", "?assignee=me,u2"]) {
    // Vừa mở trang: ghi lại đúng bộ lọc vừa đọc → URL không đổi.
    const f = timelineFiltersFromSearch(search, me);
    assert.equal(timelineFiltersToSearch(search, f, me), search);
  }
  // Không biết người xem (me = null) mà URL có ?assignee=me → vẫn giữ.
  assert.equal(timelineFiltersToSearch("?assignee=me,u2", timelineFiltersFromSearch("?assignee=me,u2", null), null), "?assignee=me,u2");
  // Đổi ô khác → ô PIC (chưa đổi) vẫn giữ danh sách.
  const start = "?assignee=a,b&product=p1,p2";
  const f = timelineFiltersFromSearch(start, me);
  assert.equal(timelineFiltersToSearch(start, { ...f, workType: "t9" }, me), "?assignee=a%2Cb&product=p1%2Cp2&type=t9");
  // Đổi đúng ô PIC → ghi giá trị mới (1 giá trị); bỏ lọc → xoá tham số.
  assert.equal(timelineFiltersToSearch(start, { ...f, assignee: "c" }, me), "?assignee=c&product=p1%2Cp2");
  assert.equal(timelineFiltersToSearch(start, { ...f, product: "all" }, me), "?assignee=a%2Cb");
});
