// node:test — chạy: npx tsx --test src/lib/team-week/model.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildProjectRows,
  buildTeamRows,
  countByStatus,
  filterTeamRows,
  groupStats,
  groupUnitsByProject,
  memberStats,
  parseTeamGroup,
  sortUnits,
  taskProjectId,
  teamAverage,
  teamMembersOfKind,
  teamViewWithRiskFlag,
  unitItemId,
  weekDoneTotal,
  type TeamWeekTask,
} from "@/lib/team-week/model";
import type { TeamWeekGoals } from "@/lib/team-week/weekly-goal-model";

// Tuần T2 02/11/2026 → CN 08/11/2026; hôm nay T5 05/11 → theo nhịp (T2–T7) nên xong 67%.
const DAYS = ["2026-11-02", "2026-11-03", "2026-11-04", "2026-11-05", "2026-11-06", "2026-11-07", "2026-11-08"];
const TODAY = "2026-11-05";

const task = (id: string, progress: number, over: Partial<TeamWeekTask> = {}): TeamWeekTask => ({
  kind: "item",
  id,
  key: `A-${id}`,
  title: `Việc ${id}`,
  spaceId: "s1",
  parent: null,
  status: progress >= 100 ? "DONE" : "IN_PROGRESS",
  deadline: null,
  progress,
  history: DAYS.map((date) => ({ date, percent: null, spentMinutes: null })),
  startPercent: 0,
  ...over,
});
const member = (id: string, name: string, tasks: TeamWeekTask[] | null) => ({ person: { id, name, avatarUrl: null }, tasks });

test("trạng thái: Off track (chậm > 10 điểm) · Rủi ro (chậm ≤ 10 hoặc có việc quá hạn) · On track · Chưa tới tuần · Không có việc", () => {
  assert.equal(memberStats([task("a", 40)], DAYS, TODAY).status, "off"); // 40 vs 67
  assert.equal(memberStats([task("a", 60)], DAYS, TODAY).status, "risk"); // 60 vs 67
  assert.equal(memberStats([task("a", 80)], DAYS, TODAY).status, "on");
  // Đúng nhịp nhưng có việc quá hạn → Rủi ro
  const late = memberStats([task("a", 100), task("b", 50, { deadline: "2026-11-04" })], DAYS, TODAY);
  assert.deepEqual([late.percent, late.status, late.overdueCount, late.doneCount], [75, "risk", 1, 1]);
  assert.equal(memberStats([task("a", 0)], DAYS, "2026-10-30").status, "upcoming");
  assert.equal(memberStats([], DAYS, TODAY).status, "idle");
});

test("% tuần như Công việc tuần: subtask có việc cha trong tuần không tính lại", () => {
  const us = task("us", 50);
  const sub = task("s", 0, { kind: "subtask", parent: { id: "us", key: "A-us", title: "US" } });
  const s = memberStats([us, sub], DAYS, TODAY);
  assert.deepEqual([s.percent, s.units.map((u) => u.id)], [50, ["us"]]);
  assert.equal(unitItemId(sub), "us");
  assert.equal(unitItemId(us), "us");
});

test("buildTeamRows: cần chú ý lên đầu, cùng nhóm chậm nhiều hơn trước; đếm / lọc / TB đội", () => {
  const rows = buildTeamRows({
    days: DAYS,
    today: TODAY,
    members: [
      member("u1", "An", [task("a", 80)]),
      member("u2", "Bình", [task("a", 20)]),
      member("u3", "Chi", []),
      member("u4", "Dũng", [task("a", 50)]),
      member("u5", "Em", null),
    ],
  });
  assert.deepEqual(rows.map((r) => r.member.person.id), ["u2", "u4", "u1", "u3", "u5"]);
  assert.deepEqual(countByStatus(rows), { off: 2, risk: 0, on: 1, upcoming: 0, idle: 2 });
  assert.deepEqual(filterTeamRows(rows, "off").map((r) => r.member.person.id), ["u2", "u4"]);
  assert.equal(teamAverage(rows), 50);
});

test("sortUnits: chưa xong trước, hạn sớm trước, không hạn xuống cuối", () => {
  const out = sortUnits([task("1", 100), task("2", 10), task("3", 10, { deadline: "2026-11-06" }), task("4", 10, { deadline: "2026-11-03" })]);
  assert.deepEqual(out.map((t) => t.id), ["4", "3", "2", "1"]);
});

test("đầu tuần: việc dở từ sprint trước bắt đầu lại từ 0%, việc xong từ trước tuần không tính vào số việc / % (owner 2026-11-02)", () => {
  const carried = task("a", 60, { startPercent: 60 });
  const doneBefore = task("b", 100, { startPercent: 100 });
  const s = memberStats([carried, doneBefore], DAYS, "2026-11-02");
  assert.deepEqual([s.percent, s.units.map((u) => u.id), s.doneCount], [0, ["a"], 0]);
  // Chỉ có việc xong từ trước → không có việc phải làm trong tuần
  assert.equal(memberStats([doneBefore], DAYS, "2026-11-02").status, "idle");
});

test("QMSDEV-55: TB đội gộp trọng số theo tổng giờ mỗi người (AC7)", () => {
  const mk = (id: string, percent: number, minutes: number) => ({
    member: { person: { id, name: id, avatarUrl: null }, tasks: [] },
    stats: { percent, weight: minutes } as never,
  });
  assert.equal(teamAverage([mk("x", 60, 600), mk("y", 100, 1800)] as never), 90);
  assert.equal(teamAverage([mk("x", 60, 0), mk("y", 100, 0)] as never), 80);
});

// ---------- EXC-1840: gom theo người phụ trách / theo dự án ----------

const GOALS: TeamWeekGoals = {
  projects: [
    { id: "Q", name: "Quảng bá", spaceId: "s", direction: null, hasGoal: false },
    { id: "P", name: "Phát triển", spaceId: "s", direction: "Chốt 5 club", hasGoal: true },
  ],
  itemProjects: { p1: "P", p2: "P", q1: "Q", hidden: "X" },
};

test("parseTeamGroup (AC1, AC6): không có tham số / giá trị lạ → theo người; group=project → theo dự án", () => {
  assert.equal(parseTeamGroup(undefined), "person");
  assert.equal(parseTeamGroup(null), "person");
  assert.equal(parseTeamGroup("abc"), "person");
  assert.equal(parseTeamGroup("project"), "project");
  assert.equal(parseTeamGroup(["project", "person"]), "project");
});

test("taskProjectId: subtask lấy dự án của việc cha; việc không có dự án → null", () => {
  assert.equal(taskProjectId(task("p1", 0), GOALS), "P");
  assert.equal(taskProjectId(task("s", 0, { kind: "subtask", parent: { id: "q1", key: "A-q1", title: "US" } }), GOALS), "Q");
  assert.equal(taskProjectId(task("z", 0), GOALS), null);
  assert.equal(taskProjectId(task("p1", 0), null), null);
});

test("groupUnitsByProject (AC2): dự án A→Z, Không thuộc dự án cuối; dự án không đọc được vào nhóm chung", () => {
  const groups = groupUnitsByProject([task("z", 10), task("q1", 10), task("hidden", 10), task("p2", 100), task("p1", 10)], GOALS);
  assert.deepEqual(
    groups.map((g) => [g.project?.name ?? null, g.items.map((t) => t.id)]),
    [
      ["Phát triển", ["p1", "p2"]],
      ["Quảng bá", ["q1"]],
      [null, ["hidden", "z"]],
    ],
  );
  assert.deepEqual(groupUnitsByProject([task("p1", 0)], null).map((g) => g.project), [null]);
});

test("buildProjectRows (AC3): % / trạng thái dự án = công thức dòng người trên mọi việc của dự án", () => {
  const view = {
    days: DAYS,
    today: TODAY,
    goals: GOALS,
    members: [
      member("u1", "An", [task("p1", 100), task("z", 50)]),
      member("u2", "Bình", [task("p2", 20)]),
      member("u3", "Chi", [task("q1", 80)]),
      member("u4", "Dũng", null),
    ],
  };
  const rows = buildProjectRows(view);
  assert.deepEqual(rows.map((r) => r.project?.id ?? null), ["P", "Q", null]);
  const p = rows[0];
  const same = groupStats([task("p1", 100), task("p2", 20)], DAYS, TODAY);
  assert.deepEqual([p.stats.percent, p.stats.status], [same.percent, same.status]);
  assert.deepEqual([p.stats.percent, p.stats.status], [60, "risk"]);
  assert.equal(rows[1].stats.status, "on");
  assert.equal(rows[2].stats.percent, 50);
});

test("buildProjectRows (AC4): % người trong dự án chỉ tính việc của người đó trong dự án; người chậm lên trước", () => {
  const rows = buildProjectRows({
    days: DAYS,
    today: TODAY,
    goals: GOALS,
    members: [member("u1", "An", [task("p1", 100), task("z", 0)]), member("u2", "Bình", [task("p2", 20)])],
  });
  const p = rows.find((r) => r.project?.id === "P")!;
  assert.deepEqual(
    p.people.map((r) => [r.member.person.id, r.stats.percent, r.stats.units.map((u) => u.id)]),
    [
      ["u2", 20, ["p2"]],
      ["u1", 100, ["p1"]],
    ],
  );
});

test("buildProjectRows (AC5): người không có việc trong dự án không hiện; dự án chỉ có việc xong từ trước tuần bị bỏ", () => {
  const rows = buildProjectRows({
    days: DAYS,
    today: TODAY,
    goals: GOALS,
    members: [member("u1", "An", [task("p1", 30)]), member("u2", "Bình", []), member("u3", "Chi", [task("q1", 100, { startPercent: 100 })])],
  });
  assert.deepEqual(rows.map((r) => r.project?.id ?? null), ["P"]);
  assert.deepEqual(rows[0].people.map((r) => r.member.person.id), ["u1"]);
});

test("buildProjectRows: việc cha của người này + subtask của người khác chỉ tính 1 lần trong dự án; việc trùng không tính 2 lần", () => {
  const sub = task("s", 0, { kind: "subtask", parent: { id: "p1", key: "A-p1", title: "US" } });
  const rows = buildProjectRows({
    days: DAYS,
    today: TODAY,
    goals: GOALS,
    members: [member("u1", "An", [task("p1", 50)]), member("u2", "Bình", [sub, task("p1", 50)])],
  });
  assert.deepEqual(rows[0].stats.units.map((u) => u.id), ["p1"]);
  assert.equal(rows[0].people.length, 2);
});

test("lọc / đếm theo trạng thái dự án (G5)", () => {
  const rows = buildProjectRows({
    days: DAYS,
    today: TODAY,
    goals: GOALS,
    members: [member("u1", "An", [task("p1", 10), task("q1", 90)])],
  });
  assert.deepEqual(filterTeamRows(rows, "off").map((r) => r.project?.id), ["P"]);
  assert.deepEqual(countByStatus(rows), { off: 1, risk: 0, on: 1, upcoming: 0, idle: 0 });
});

test("teamViewWithRiskFlag: gắn cờ vá việc ở mọi người có việc đó, giữ nguyên người khác và trạng thái tuần", () => {
  const view = {
    weekStart: DAYS[0],
    days: DAYS,
    today: TODAY,
    members: [member("u1", "An", [task("a", 40, { typeName: "Story" })]), member("u2", "Bình", [task("b", 10)]), member("u3", "Chi", null)],
  };
  const next = teamViewWithRiskFlag(view, { workItemId: "a", atRisk: true, riskNote: "Chờ API" });
  assert.equal(next.members[0].tasks?.[0].atRisk, true);
  assert.equal(next.members[0].tasks?.[0].riskNote, "Chờ API");
  assert.equal(next.members[1], view.members[1]);
  assert.equal(next.members[2], view.members[2]);
  // Cờ do người đặt không đổi trạng thái On track / Rủi ro hệ thống tự tính.
  assert.equal(buildTeamRows(next)[0].stats.status, buildTeamRows(view)[0].stats.status);
});

test("teamViewWithRiskFlag: subtask trùng id không bị vá; không ai có việc → trả lại view cũ", () => {
  const view = { weekStart: DAYS[0], days: DAYS, today: TODAY, members: [member("u1", "An", [task("a", 40, { kind: "subtask" })])] };
  assert.equal(teamViewWithRiskFlag(view, { workItemId: "a", atRisk: true, riskNote: "R" }), view);
  assert.equal(teamViewWithRiskFlag(view, { workItemId: "zz", atRisk: false, riskNote: null }), view);
});

test("OGS-118: bộ chuyển Người / Agent AI / Tất cả chọn dòng; số liệu mặc định chỉ người thật", () => {
  const view = {
    members: [member("u1", "Toàn", [task("a", 100), task("b", 0)])],
    agents: [member("bot", "Agent Dev", [task("c", 100), task("d", 100), task("e", 0)])],
  };
  assert.deepEqual(teamMembersOfKind(view, "people").map((m) => m.person.id), ["u1"]);
  assert.deepEqual(teamMembersOfKind(view, "agent").map((m) => m.person.id), ["bot"]);
  assert.deepEqual(teamMembersOfKind(view, "all").map((m) => m.person.id), ["u1", "bot"]);
  assert.deepEqual(teamMembersOfKind({ members: view.members }, "agent"), []);
  const agentRows = buildTeamRows({ members: teamMembersOfKind(view, "agent"), days: DAYS, today: TODAY });
  assert.deepEqual(weekDoneTotal(agentRows), { done: 2, total: 3 });
  const peopleRows = buildTeamRows({ members: teamMembersOfKind(view, "people"), days: DAYS, today: TODAY });
  assert.deepEqual(weekDoneTotal(peopleRows), { done: 1, total: 2 });
});
