// node:test — chạy: npx tsx --test src/lib/backlog-filter.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  backlogFiltersToSearch,
  collectManagers,
  countActiveFilters,
  dailyRedirectHref,
  EMPTY_BACKLOG_FILTERS,
  matchesBacklogFilters,
  NO_ASSIGNEE,
  parseBacklogFilters,
  effectiveProduct,
} from "@/lib/backlog-filter";

const P1 = { id: "p1", name: "Bảng điểm" };
const P2 = { id: "p2", name: "Arena App" };

test("effectiveProduct: sản phẩm của chính việc trước, chưa gắn → theo Epic cha, không có → null", () => {
  // US / Task không thuộc epic nào vẫn có sản phẩm (owner 2026-10-30)
  assert.deepEqual(effectiveProduct({ product: P1, parent: null }), P1);
  // Có epic: việc tự gắn sản phẩm khác → sản phẩm của việc
  assert.deepEqual(effectiveProduct({ product: P2, parent: { id: "e1", product: P1 } }), P2);
  // Chưa gắn → thừa hưởng từ epic
  assert.deepEqual(effectiveProduct({ product: null, parent: { id: "e1", product: P1 } }), P1);
  assert.equal(effectiveProduct({ product: null, parent: null }), null);
});

const row = (manager: { id: string; name: string } | null, subManagers: ({ id: string; name: string } | null)[] = []) => ({
  title: "Việc",
  assignee: null,
  parent: null,
  release: null,
  workItemType: null,
  manager,
  subtasks: subManagers.map((m) => ({ assignee: null, manager: m })),
});
const LAN = { id: "u-lan", name: "Lan" };
const AN = { id: "u-an", name: "An" };

test("Người phụ trách: lọc theo người phụ trách của việc + của subtask; 'none' = việc chưa chọn", () => {
  const f = { ...EMPTY_BACKLOG_FILTERS, managers: ["u-lan"] };
  assert.equal(matchesBacklogFilters(row(LAN), f), true);
  assert.equal(matchesBacklogFilters(row(AN), f), false);
  assert.equal(matchesBacklogFilters(row(AN, [LAN]), f), true);
  assert.equal(matchesBacklogFilters(row(null), { ...EMPTY_BACKLOG_FILTERS, managers: [NO_ASSIGNEE] }), true);
  assert.equal(matchesBacklogFilters(row(LAN), { ...EMPTY_BACKLOG_FILTERS, managers: [NO_ASSIGNEE] }), false);
  assert.equal(countActiveFilters(f), 1);
});

test("Người phụ trách trên URL: ?manager=me ↔ chip 'Của tôi'; nhiều người ghi id thật", () => {
  const parsed = parseBacklogFilters({ manager: "me,u-an" }, "u-me");
  assert.deepEqual(parsed.managers, ["u-me", "u-an"]);
  assert.equal(backlogFiltersToSearch("", { ...EMPTY_BACKLOG_FILTERS, managers: ["u-me"] }, "u-me"), "?manager=me");
  assert.equal(backlogFiltersToSearch("?x=1", { ...EMPTY_BACKLOG_FILTERS, managers: ["u-me", "u-an"] }, "u-me"), "?x=1&manager=u-me%2Cu-an");
  assert.equal(backlogFiltersToSearch("?manager=me", EMPTY_BACKLOG_FILTERS, "u-me"), "");
});

test("collectManagers: người phụ trách của việc + subtask, không trùng, người xem đứng đầu", () => {
  const people = collectManagers([row(LAN, [AN]), row(null, [LAN]), row({ id: "u-me", name: "Tôi" })], "u-me");
  assert.deepEqual(people.map((p) => p.id), ["u-me", "u-an", "u-lan"]);
});

test("bộ lọc Giai đoạn: URL ?stage= ↔ bộ lọc, nhiều giá trị là OR, 'none' = việc thường không agent", () => {
  const f = parseBacklogFilters({ stage: "release,none" }, null);
  assert.deepEqual(f.stages, ["release", "none"]);
  assert.equal(countActiveFilters(f), 1);
  assert.equal(backlogFiltersToSearch("", f, null), "?stage=release%2Cnone");
  const base = { title: "Việc", assignee: null, parent: null, release: null, workItemType: null };
  assert.equal(matchesBacklogFilters({ ...base, workStage: { key: "release" } }, f), true);
  assert.equal(matchesBacklogFilters({ ...base, workStage: null }, f), true);
  assert.equal(matchesBacklogFilters({ ...base }, f), true);
  assert.equal(matchesBacklogFilters({ ...base, workStage: { key: "doing" } }, f), false);
  assert.equal(matchesBacklogFilters({ ...base, workStage: { key: "doing" } }, EMPTY_BACKLOG_FILTERS), true);
});

test("OGS-35: ô tìm kiếm khớp cả mã TASK-#### và mã cũ KEY-n", () => {
  const item = { title: "Làm báo giá", taskCode: "TASK-0042", taskNumber: 35, assignee: null, parent: null, release: null, workItemType: null };
  const q = (query: string) => ({ ...EMPTY_BACKLOG_FILTERS, query });
  assert.equal(matchesBacklogFilters(item, q("TASK-0042"), "OGS"), true);
  assert.equal(matchesBacklogFilters(item, q("task-42"), "OGS"), true);
  assert.equal(matchesBacklogFilters(item, q("OGS-35"), "OGS"), true);
  assert.equal(matchesBacklogFilters(item, q("báo giá"), "OGS"), true);
  assert.equal(matchesBacklogFilters(item, q("OGS-36"), "OGS"), false);
});

test("OGS-283: link cũ tab Hằng ngày → Backlog bật sẵn lọc Của tôi (manager=me)", () => {
  assert.equal(dailyRedirectHref("sp1", {}), "/spaces/sp1?manager=me");
  // Đã có ?manager= → giữ nguyên, không ghi đè bằng me.
  assert.equal(dailyRedirectHref("sp1", { manager: "u2,none" }), "/spaces/sp1?manager=u2%2Cnone");
  assert.equal(dailyRedirectHref("sp1", { manager: "me" }), "/spaces/sp1?manager=me");
  // manager rỗng = như không có → me; tham số khác giữ lại.
  assert.equal(dailyRedirectHref("sp1", { manager: "", q: "báo cáo" }), "/spaces/sp1?q=b%C3%A1o+c%C3%A1o&manager=me");
  // Tham số lặp → lấy giá trị đầu (như searchParams của page); id space được mã hoá.
  assert.equal(dailyRedirectHref("a b", { manager: ["u1", "u2"] }), "/spaces/a%20b?manager=u1");
  // URL tạo ra đọc lại đúng bộ lọc Người phụ trách = người xem.
  const params = Object.fromEntries(new URL(`http://x${dailyRedirectHref("sp1", {})}`).searchParams);
  assert.deepEqual(parseBacklogFilters(params, "u1").managers, ["u1"]);
});

// ───────── OGS-284: lọc Sprint / Dự án / chip hạn ─────────

const item = (over: Record<string, unknown> = {}) => ({
  title: "Việc",
  assignee: null,
  parent: null,
  release: null,
  workItemType: null,
  ...over,
});

test("OGS-284: ?sprint= / ?project= / ?due= đọc và ghi lại URL, đếm vào số bộ lọc", () => {
  const f = parseBacklogFilters({ sprint: "s1", project: "none", due: "overdue" }, "u-me");
  assert.equal(f.sprintId, "s1");
  assert.equal(f.projectId, "none");
  assert.equal(f.due, "overdue");
  assert.equal(countActiveFilters(f), 3);
  assert.equal(backlogFiltersToSearch("", f, "u-me"), "?sprint=s1&project=none&due=overdue");
  // Giá trị chip lạ → bỏ.
  assert.equal(parseBacklogFilters({ due: "tomorrow" }, null).due, "");
  assert.equal(backlogFiltersToSearch("?due=today", EMPTY_BACKLOG_FILTERS, null), "");
});

test("OGS-284: lọc Sprint — none = chưa xếp sprint; màn không có dữ liệu sprint thì bỏ qua", () => {
  const f = { ...EMPTY_BACKLOG_FILTERS, sprintId: "s1" };
  assert.equal(matchesBacklogFilters(item({ sprintId: "s1" }), f), true);
  assert.equal(matchesBacklogFilters(item({ sprintId: "s2" }), f), false);
  assert.equal(matchesBacklogFilters(item({ sprintId: null }), f), false);
  assert.equal(matchesBacklogFilters(item({ sprintId: null }), { ...f, sprintId: "none" }), true);
  assert.equal(matchesBacklogFilters(item({ sprintId: "s1" }), { ...f, sprintId: "none" }), false);
  assert.equal(matchesBacklogFilters(item(), f), true);
});

test("OGS-284: lọc Dự án qua Epic cha — none = chưa có dự án; không có bảng Epic → dự án thì bỏ qua", () => {
  const projectOfEpic = new Map([["e1", "p1"]]);
  const inP1 = item({ parent: { id: "e1" } });
  const noProject = item({ parent: { id: "e9" } });
  const f = { ...EMPTY_BACKLOG_FILTERS, projectId: "p1" };
  assert.equal(matchesBacklogFilters(inP1, f, undefined, { projectOfEpic }), true);
  assert.equal(matchesBacklogFilters(noProject, f, undefined, { projectOfEpic }), false);
  assert.equal(matchesBacklogFilters(noProject, { ...f, projectId: "none" }, undefined, { projectOfEpic }), true);
  assert.equal(matchesBacklogFilters(item(), { ...f, projectId: "none" }, undefined, { projectOfEpic }), true);
  assert.equal(matchesBacklogFilters(noProject, f), true);
});

test("OGS-284: chip Hôm nay / Trễ hạn — chỉ việc chưa đóng có hạn", () => {
  const today = "2026-12-26";
  const f = (due: "today" | "overdue") => ({ ...EMPTY_BACKLOG_FILTERS, due });
  const ctx = { today };
  const at = (deadline: string | null, status = "TODO") => item({ deadline, status });
  assert.equal(matchesBacklogFilters(at("2026-12-26T00:00:00.000Z"), f("today"), undefined, ctx), true);
  assert.equal(matchesBacklogFilters(at("2026-12-25T00:00:00.000Z"), f("today"), undefined, ctx), false);
  assert.equal(matchesBacklogFilters(at("2026-12-25T00:00:00.000Z"), f("overdue"), undefined, ctx), true);
  assert.equal(matchesBacklogFilters(at("2026-12-26T00:00:00.000Z"), f("overdue"), undefined, ctx), false);
  assert.equal(matchesBacklogFilters(at("2026-12-20T00:00:00.000Z", "DONE"), f("overdue"), undefined, ctx), false);
  assert.equal(matchesBacklogFilters(at("2026-12-26T00:00:00.000Z", "CANCELLED"), f("today"), undefined, ctx), false);
  assert.equal(matchesBacklogFilters(at(null), f("overdue"), undefined, ctx), false);
  assert.equal(matchesBacklogFilters(item({ deadline: new Date("2026-12-26T00:00:00.000Z"), status: "IN_PROGRESS" }), f("today"), undefined, ctx), true);
});
