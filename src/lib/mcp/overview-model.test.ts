import { test } from "node:test";
import assert from "node:assert/strict";
import type { WeekBrief } from "@/lib/agent/week";
import type { GoalListNode } from "@/lib/goal-types";
import { TOOL_DEFS } from "@/lib/mcp/tool-defs";
import {
  filterWeek,
  fold,
  goalRows,
  GOALS_MAX,
  OVERVIEW_TOOL_DEFS,
  planStatusLabel,
} from "./overview-model";

test("overview tools: all read-only, listed in TOOL_DEFS, names unique", () => {
  for (const def of OVERVIEW_TOOL_DEFS) {
    assert.equal(def.annotations.readOnlyHint, true, def.name);
    assert.equal(def.annotations.destructiveHint, false, def.name);
    assert.ok(TOOL_DEFS.some((t) => t.name === def.name), def.name);
  }
  assert.deepEqual(
    OVERVIEW_TOOL_DEFS.map((d) => d.name),
    ["week_progress", "list_projects", "get_project", "list_goals"],
  );
  assert.deepEqual(TOOL_DEFS.find((t) => t.name === "get_project")?.inputSchema.required, ["project"]);
});

test("create_task / update_task accept project (update allows null to remove)", () => {
  const create = TOOL_DEFS.find((t) => t.name === "create_task")!;
  const update = TOOL_DEFS.find((t) => t.name === "update_task")!;
  assert.ok("project" in create.inputSchema.properties);
  assert.deepEqual((update.inputSchema.properties.project as { type: unknown }).type, ["string", "null"]);
});

test("fold: bỏ dấu + chữ hoa, đ → d", () => {
  assert.equal(fold("  Giải cúp QG Thái Nguyên "), "giai cup qg thai nguyen");
  assert.equal(fold("Đặng"), "dang");
});

const week: WeekBrief = {
  weekStart: "2026-11-23",
  today: "2026-11-28",
  team: {
    average: 60,
    expected: 80,
    people: [
      { name: "An", username: "an", status: "On track", percent: 90, gapPoints: 10, tasks: 4, done: 3, overdue: 0 },
      { name: "Bình", username: "binh", status: "Off track", percent: 20, gapPoints: -60, tasks: 5, done: 1, overdue: 2 },
    ],
    noWork: ["Chi"],
  },
  products: [
    { name: "Scoreboard", progressPct: 70, tasks: 10, done: 7, overdue: 1, people: 3, scheduledHours: 20, sprintGoals: [] },
    { name: "Arena App", progressPct: 40, tasks: 8, done: 3, overdue: 0, people: 2, scheduledHours: 10, sprintGoals: [] },
  ],
};

test("filterWeek: lọc người theo username (bỏ @, không phân biệt hoa thường), sản phẩm theo chữ bỏ dấu", () => {
  const byPerson = filterWeek(week, { person: "@BINH" });
  assert.ok(!("error" in byPerson.team));
  if (!("error" in byPerson.team)) {
    assert.deepEqual(byPerson.team.people.map((p) => p.username), ["binh"]);
    assert.deepEqual(byPerson.team.noWork, []);
  }
  const byProduct = filterWeek(week, { product: "score" });
  assert.ok(!("error" in byProduct.products));
  if (!("error" in byProduct.products)) assert.deepEqual(byProduct.products.map((p) => p.name), ["Scoreboard"]);
  assert.deepEqual(filterWeek(week, {}), week);
});

test("filterWeek: phần lỗi giữ nguyên", () => {
  const broken: WeekBrief = { ...week, team: { error: "Không đọc được" }, products: { error: "x" } };
  assert.deepEqual(filterWeek(broken, { person: "an", product: "a" }), broken);
});

test("planStatusLabel: tiếng Việt, null = Chưa lên plan", () => {
  assert.equal(planStatusLabel("cho-duyet"), "Plan chờ duyệt");
  assert.equal(planStatusLabel(null), "Chưa lên plan");
});

const goal = (id: string, title: string, status: GoalListNode["status"], children: GoalListNode[] = [], product: string | null = null): GoalListNode => ({
  id,
  title,
  status,
  score: 7,
  owner: { id: "u", name: "An" },
  product: product ? { id: product, name: product } : null,
  parentId: null,
  startDate: new Date("2026-10-01T00:00:00Z"),
  endDate: null,
  updatedAt: new Date("2026-11-01T00:00:00Z"),
  lastUpdateAt: null,
  epicCount: 2,
  keyResults: [
    {
      id: `${id}-kr`,
      goalId: id,
      title: `KR doanh thu ${title}`,
      description: null,
      status: "AT_RISK",
      score: 4,
      owner: null,
      startDate: null,
      endDate: null,
      lastUpdateAt: null,
      targetValue: 200,
      currentValue: 120,
      canEdit: false,
    },
  ],
  children,
  canEdit: false,
  canDelete: false,
});

test("goalRows: phẳng cha → con, mặc định bỏ goal xong / huỷ, ghi tên goal cha, KR gọn", () => {
  const tree = [goal("g1", "Tăng trưởng Q4", "ON_TRACK", [goal("g2", "Scoreboard 200 club", "OFF_TRACK", [], "Scoreboard"), goal("g3", "Cũ", "DONE")])];
  const r = goalRows(tree, {}, (id) => `/goals/${id}`);
  assert.deepEqual(r.goals.map((g) => g.title), ["Tăng trưởng Q4", "Scoreboard 200 club"]);
  assert.equal(r.goals[1].parent, "Tăng trưởng Q4");
  assert.equal(r.goals[1].url, "/goals/g2");
  assert.equal(r.goals[0].start, "2026-10-01");
  assert.match(r.goals[1].status, /Off track/);
  assert.deepEqual(r.goals[0].key_results[0], { title: "KR doanh thu Tăng trưởng Q4", status: r.goals[0].key_results[0].status, score: 4, current: 120, target: 200, pic: null });
  assert.equal(goalRows(tree, { includeClosed: true }, String).total, 3);
  assert.deepEqual(goalRows(tree, { status: "DONE" }, String).goals.map((g) => g.title), ["Cũ"]);
  assert.deepEqual(goalRows(tree, { product: "scoreboard" }, String).goals.map((g) => g.title), ["Scoreboard 200 club"]);
  // q khớp tiêu đề KR cũng giữ goal.
  assert.deepEqual(goalRows(tree, { q: "doanh thu tang truong" }, String).goals.map((g) => g.title), ["Tăng trưởng Q4"]);
});

test("goalRows: tối đa GOALS_MAX dòng, total đếm đủ", () => {
  const many = Array.from({ length: GOALS_MAX + 5 }, (_, i) => goal(`g${i}`, `Goal ${i}`, "PENDING"));
  const r = goalRows(many, {}, String);
  assert.equal(r.total, GOALS_MAX + 5);
  assert.equal(r.goals.length, GOALS_MAX);
});
