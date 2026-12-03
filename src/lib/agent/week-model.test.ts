import { test } from "node:test";
import assert from "node:assert/strict";
import { summarizeProductWeek, summarizeTeamWeek, type TeamRowInput } from "./week-model";

const row = (id: string, name: string, stats: Partial<TeamRowInput["stats"]>): TeamRowInput => ({
  member: { person: { id, name } },
  stats: { status: "on", percent: 50, expected: 67, gap: -17, unitCount: 4, doneCount: 1, overdueCount: 0, ...stats },
});

test("summarizeTeamWeek: giữ thứ tự Toàn đội, nhãn trạng thái tiếng Việt, gom người không có việc", () => {
  const rows = [
    row("u1", "Nguyễn Vũ", { status: "off", percent: 33, gap: -34, unitCount: 9, doneCount: 3, overdueCount: 2 }),
    row("u2", "Văn Tứ Phi Lân", { status: "on", percent: 85, gap: 18, unitCount: 9, doneCount: 6 }),
    row("u3", "Hà", { status: "idle", percent: null, expected: 67, gap: null, unitCount: 0, doneCount: 0 }),
  ];
  const team = summarizeTeamWeek(rows, new Map([["u1", "vu.nguyen"]]), 55);
  assert.equal(team.average, 55);
  assert.equal(team.expected, 67);
  assert.deepEqual(team.people[0], {
    name: "Nguyễn Vũ",
    username: "vu.nguyen",
    status: "Off track",
    percent: 33,
    gapPoints: -34,
    tasks: 9,
    done: 3,
    overdue: 2,
  });
  assert.equal(team.people[1].status, "On track");
  assert.equal(team.people.length, 2);
  assert.deepEqual(team.noWork, ["Hà"]);
});

test("summarizeProductWeek: tiến độ, giờ xếp lịch làm tròn, goal sprint gọn", () => {
  const brief = summarizeProductWeek(
    {
      product: { id: "p1", name: "Bảng điểm" },
      people: [{ id: "a" }, { id: "b" }],
      summary: { tasks: 31, done: 20, overdue: 0, avgProgress: 71, scheduledMinutes: 4710 },
      sprintGoals: [{ sprintName: "T.11-1", spaceName: "Execution", status: "ACTIVE", goal: "Upgrade BXH Carom\n- Đẩy MAU lên 100/days" }],
    },
  );
  assert.deepEqual(brief, {
    name: "Bảng điểm",
    progressPct: 71,
    tasks: 31,
    done: 20,
    overdue: 0,
    people: 2,
    scheduledHours: 78.5,
    sprintGoals: [{ sprint: "T.11-1", space: "Execution", status: "ACTIVE", goal: "Upgrade BXH Carom · - Đẩy MAU lên 100/days" }],
  });
});

test("summarizeProductWeek: goal trống bị bỏ", () => {
  const brief = summarizeProductWeek(
    { product: { id: "p2", name: "App" }, people: [], summary: { tasks: 0, done: 0, overdue: 0, avgProgress: null, scheduledMinutes: 0 }, sprintGoals: [{ sprintName: "S", spaceName: "X", status: "ACTIVE", goal: " " }] },
  );
  assert.deepEqual(brief.sprintGoals, []);
  assert.equal(brief.progressPct, null);
});
