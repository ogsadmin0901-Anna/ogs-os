// node:test — chạy: node --import tsx --test src/lib/all-work/all-work-model.test.ts
// OGS-141: bộ lọc "Tất cả việc" (URL ↔ bộ lọc, lối tắt, hạn, điều kiện truy vấn, nhóm).
import { test } from "node:test";
import assert from "node:assert/strict";
import { deadlineBucket } from "@/components/my-tasks/my-work-groups";
import {
  ALL_WORK_PAGE_SIZE,
  DEFAULT_ALL_WORK_QUERY,
  NONE,
  UNASSIGNED_WORK_HREF,
  allWorkBaseWhere,
  allWorkFilterCount,
  allWorkHref,
  allWorkOrderBy,
  allWorkQueryString,
  allWorkWhere,
  clearAllWorkFilters,
  dbDate,
  dueRange,
  matchesDue,
  parseAllWorkQuery,
  parseOffset,
  sectionsOf,
  shortcutActive,
  toggleShortcut,
  withShortcut,
  workKey,
  type AllWorkQuery,
  type AllWorkRow,
} from "./all-work-model";

const TODAY = "2026-12-11"; // Thứ 5 → tuần T2 07/12 → CN 13/12
const CTX = { today: TODAY, agentIds: ["bot-1"] };

test("URL: mặc định không ghi gì; đọc lại đúng bộ lọc đã ghi", () => {
  assert.equal(allWorkQueryString(DEFAULT_ALL_WORK_QUERY), "");
  assert.equal(allWorkHref(), "/all-work");
  const q: AllWorkQuery = {
    assignee: [NONE, "u1"],
    customer: ["c1"],
    project: [NONE],
    space: ["s1", "s2"],
    freelancer: "fl1",
    status: ["TODO", "DONE"],
    due: "overdue",
    kind: "all",
    group: "customer",
  };
  const qs = allWorkQueryString(q);
  assert.deepEqual(parseAllWorkQuery(Object.fromEntries(new URLSearchParams(qs))), q);
});

test("URL: giá trị lạ bị bỏ, 'none' chỉ nhận ở Người làm / Khách / Dự án, mặc định Người | Không nhóm", () => {
  const q = parseAllWorkQuery({ assignee: "u1,,u1,<x>", space: "none,s1", status: "DONE,FOO,TODO", due: "tomorrow", kind: "robot", group: "x" });
  assert.deepEqual(q.assignee, ["u1"]);
  assert.deepEqual(q.space, ["s1"]);
  assert.deepEqual(q.status, ["TODO", "DONE"]);
  assert.equal(q.due, null);
  assert.equal(q.kind, "people");
  assert.equal(q.group, "none");
  assert.deepEqual(parseAllWorkQuery({ assignee: ["none", "u2"] }).assignee, [NONE]);
});

test("thẻ Tổng quan CEO mở thẳng lối tắt Chưa gán người", () => {
  assert.equal(UNASSIGNED_WORK_HREF, "/all-work?assignee=none");
  const q = parseAllWorkQuery(Object.fromEntries(new URL(`http://x${UNASSIGNED_WORK_HREF}`).searchParams));
  assert.ok(shortcutActive(q, "unassigned"));
  assert.equal(q.kind, "people");
  assert.deepEqual(q.status, []);
});

test("lối tắt: bấm đặt đúng 1 bộ lọc, giữ bộ lọc khác; bấm lại thì bỏ", () => {
  const base: AllWorkQuery = { ...DEFAULT_ALL_WORK_QUERY, space: ["s1"] };
  const un = toggleShortcut(base, "unassigned");
  assert.deepEqual(un.assignee, [NONE]);
  assert.deepEqual(un.space, ["s1"]);
  assert.ok(shortcutActive(un, "unassigned"));
  assert.deepEqual(toggleShortcut(un, "unassigned").assignee, []);
  const late = toggleShortcut(un, "overdue");
  assert.equal(late.due, "overdue");
  assert.ok(shortcutActive(late, "unassigned") && shortcutActive(late, "overdue"));
  assert.equal(toggleShortcut(late, "today").due, "today");
  assert.equal(toggleShortcut(withShortcut(base, "today"), "today").due, null);
  // Người làm có thêm người khác → không còn là lối tắt Chưa gán người.
  assert.equal(shortcutActive({ ...base, assignee: [NONE, "u1"] }, "unassigned"), false);
});

test("Hạn: Quá hạn / Hôm nay / Tuần này khớp nhóm hạn của Việc của tôi (deadlineBucket)", () => {
  assert.deepEqual(dueRange("overdue", TODAY), { from: null, to: "2026-12-10" });
  assert.deepEqual(dueRange("today", TODAY), { from: TODAY, to: TODAY });
  assert.deepEqual(dueRange("week", TODAY), { from: TODAY, to: "2026-12-13" });
  for (const d of ["2026-11-30", "2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13", "2026-12-14", "2027-01-05"]) {
    const bucket = deadlineBucket(d, TODAY);
    assert.equal(matchesDue(d, "overdue", TODAY), bucket === "overdue", d);
    assert.equal(matchesDue(d, "today", TODAY), bucket === "today", d);
    assert.equal(matchesDue(d, "week", TODAY), bucket === "today" || bucket === "week", d);
  }
  assert.equal(matchesDue(null, "overdue", TODAY), false);
});

type Where = Record<string, unknown>;
const parts = (q: AllWorkQuery) => (allWorkWhere(q, CTX) as { AND: Where[] }).AND;
const has = (q: AllWorkQuery, needle: unknown) => parts(q).some((p) => JSON.stringify(p) === JSON.stringify(needle));

test("điều kiện: việc thật ở space còn dùng, không Epic / Deal; KHÔNG lọc thành viên space hay Mức bảo mật", () => {
  const base = JSON.stringify(allWorkBaseWhere());
  assert.match(base, /"spaceId":\{"not":null\}/);
  assert.match(base, /"intake":"ACCEPTED"/);
  assert.match(base, /"notIn":\["Epic","Deal"\]/);
  assert.match(base, /"DISCOVERY"/);
  const all = JSON.stringify(allWorkWhere(DEFAULT_ALL_WORK_QUERY, CTX));
  assert.doesNotMatch(all, /members|securityLevel/);
});

test("điều kiện: mặc định chỉ việc còn mở + việc của Người; chọn trạng thái thì đúng trạng thái đó", () => {
  assert.ok(has(DEFAULT_ALL_WORK_QUERY, { status: { notIn: ["DONE", "CANCELLED"] } }));
  assert.ok(has(DEFAULT_ALL_WORK_QUERY, { OR: [{ assigneeId: null }, { assigneeId: { notIn: ["bot-1"] } }] }));
  assert.ok(has({ ...DEFAULT_ALL_WORK_QUERY, status: ["DONE"] }, { status: { in: ["DONE"] } }));
  assert.ok(has({ ...DEFAULT_ALL_WORK_QUERY, kind: "agent" }, { assigneeId: { in: ["bot-1"] } }));
  assert.equal(parts({ ...DEFAULT_ALL_WORK_QUERY, kind: "all" }).length, 2);
});

test("điều kiện: Người làm / Khách có 'Chưa gán', Dự án qua Epic cha, Không gian, Hạn", () => {
  assert.ok(has({ ...DEFAULT_ALL_WORK_QUERY, assignee: [NONE] }, { OR: [{ assigneeId: null }] }));
  assert.ok(has({ ...DEFAULT_ALL_WORK_QUERY, assignee: ["u1", NONE] }, { OR: [{ assigneeId: { in: ["u1"] } }, { assigneeId: null }] }));
  assert.ok(has({ ...DEFAULT_ALL_WORK_QUERY, customer: ["c1"] }, { OR: [{ customerId: { in: ["c1"] } }] }));
  assert.ok(
    has({ ...DEFAULT_ALL_WORK_QUERY, project: ["p1"] }, {
      OR: [{ projectGroup: { is: { projectId: { in: ["p1"] } } } }, { parent: { is: { projectGroup: { is: { projectId: { in: ["p1"] } } } } } }],
    }),
  );
  assert.ok(has({ ...DEFAULT_ALL_WORK_QUERY, space: ["s1"] }, { spaceId: { in: ["s1"] } }));
  const due = parts({ ...DEFAULT_ALL_WORK_QUERY, due: "overdue" }).find((p) => "deadline" in p) as { deadline: { lte: Date } };
  assert.equal(due.deadline.lte.toISOString(), dbDate("2026-12-10").toISOString());
  const week = parts({ ...DEFAULT_ALL_WORK_QUERY, due: "week" }).find((p) => "deadline" in p) as { deadline: { gte: Date; lte: Date } };
  assert.equal(week.deadline.gte.toISOString(), dbDate(TODAY).toISOString());
  assert.equal(week.deadline.lte.toISOString(), dbDate("2026-12-13").toISOString());
});

test("xếp dòng: theo nhóm trước, rồi hạn sớm trước (chưa có hạn cuối)", () => {
  assert.deepEqual(allWorkOrderBy("none")[0], { deadline: { sort: "asc", nulls: "last" } });
  assert.deepEqual(allWorkOrderBy("assignee")[0], { assignee: { name: "asc" } });
  assert.deepEqual(allWorkOrderBy("customer")[0], { customer: { name: "asc" } });
});

const row = (id: string, assignee: string | null, customer: string | null): AllWorkRow => ({
  id,
  key: `OGS-${id}`,
  title: id,
  type: null,
  space: { id: "s1", name: "S" },
  customer: customer ? { id: customer, name: customer.toUpperCase() } : null,
  project: null,
  assignee: assignee ? { id: assignee, name: assignee.toUpperCase() } : null,
  status: "TODO",
  priority: "MEDIUM",
  deadline: null,
});

test("nhóm: theo Người làm / Khách hàng, 'Chưa gán' là 1 nhóm, tổng lấy từ máy chủ", () => {
  const rows = [row("1", "u1", null), row("2", "u1", "c1"), row("3", null, "c1")];
  const byPerson = sectionsOf(rows, "assignee", [{ id: "u1", count: 7 }, { id: null, count: 1 }]);
  assert.deepEqual(byPerson.map((s) => [s.key, s.name, s.total, s.rows.length]), [["u1", "U1", 7, 2], [null, null, 1, 1]]);
  const byCustomer = sectionsOf(rows, "customer", []);
  assert.deepEqual(byCustomer.map((s) => [s.key, s.total]), [[null, 1], ["c1", 2]]);
  assert.equal(sectionsOf(rows, "none", []).length, 1);
});

test("số ô lọc, xoá bộ lọc giữ Người | Agent AI và Nhóm theo, mã việc, vị trí Xem thêm", () => {
  const q: AllWorkQuery = { ...DEFAULT_ALL_WORK_QUERY, assignee: [NONE], due: "today", kind: "all", group: "assignee" };
  assert.equal(allWorkFilterCount(q), 2);
  assert.deepEqual(clearAllWorkFilters(q), { ...DEFAULT_ALL_WORK_QUERY, kind: "all", group: "assignee" });
  assert.equal(workKey({ taskNumber: 138, space: { key: "OGS" } }), "OGS-138");
  assert.equal(workKey({ taskNumber: 1, taskCode: "PRJ-9", space: { key: "OGS" } }), "PRJ-9");
  assert.equal(workKey({ taskNumber: null, space: { key: "OGS" } }), null);
  assert.equal(ALL_WORK_PAGE_SIZE, 100);
  assert.equal(parseOffset(0), 0);
  assert.equal(parseOffset(200), 200);
  assert.equal(parseOffset(-1), null);
  assert.equal(parseOffset(1.5), null);
  assert.equal(parseOffset("100"), null);
});

test("OGS-145 — bộ lọc Freelancer: 1 id trên URL, điều kiện freelancerIds has, tính là 1 ô lọc, Xoá bộ lọc bỏ luôn", () => {
  assert.equal(parseAllWorkQuery({ freelancer: "fl1,fl2" }).freelancer, "fl1");
  assert.equal(parseAllWorkQuery({ freelancer: "none" }).freelancer, null);
  assert.equal(parseAllWorkQuery({ freelancer: "<x>" }).freelancer, null);
  assert.equal(parseAllWorkQuery({}).freelancer, null);
  const q: AllWorkQuery = { ...DEFAULT_ALL_WORK_QUERY, freelancer: "fl1" };
  assert.equal(allWorkQueryString(q), "freelancer=fl1");
  assert.ok(has(q, { freelancerIds: { has: "fl1" } }));
  assert.ok(!JSON.stringify(allWorkWhere(DEFAULT_ALL_WORK_QUERY, CTX)).includes("freelancerIds"));
  assert.equal(allWorkFilterCount(q), 1);
  assert.equal(clearAllWorkFilters(q).freelancer, null);
});
