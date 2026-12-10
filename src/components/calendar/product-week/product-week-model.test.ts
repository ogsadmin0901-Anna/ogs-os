// node:test — chạy: npx tsx --tsconfig tsconfig.json --test src/components/calendar/product-week/product-week-model.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import type { ProductWeekBlock, ProductWeekTask, ProductWeekView } from "@/lib/product-week/types";
import {
  ALL_PEOPLE,
  UNASSIGNED_ROW,
  buildEventLines,
  eventChipDescription,
  filterPeople,
  viewForPerson,
  averageProgress,
  blockChipDescription,
  blockChipLabel,
  buildGanttGroups,
  buildPersonRows,
  createRangeForEstimate,
  createValuesForTask,
  compactRange,
  dayHeading,
  filterByPerson,
  hasWeekContent,
  isWeekend,
  nestTasks,
  sortTasks,
  taskItemId,
  taskTone,
} from "./product-week-model";
import { testTranslator } from "@/i18n/test-translator";
const tProductWeekModel = testTranslator("components.calendar.productWeek.productWeekModel");

const DAYS = ["2026-10-26", "2026-10-27", "2026-10-28", "2026-10-29", "2026-10-30", "2026-10-31", "2026-11-01"];
const AN = { id: "u-an", name: "An", avatarUrl: null };
const BINH = { id: "u-binh", name: "Bình", avatarUrl: null };

function task(over: Partial<ProductWeekTask> = {}): ProductWeekTask {
  return {
    kind: "item",
    id: "w1",
    key: "APP-1",
    title: "Việc",
    status: "TODO",
    type: null,
    parent: null,
    spaceId: "s1",
    assignee: AN,
    deadline: null,
    progress: 0,
    estimateMinutes: null,
    weekMinutes: 0,
    reasons: ["deadline"],
    overdue: false,
    product: null,
    ...over,
  };
}

function block(over: Partial<ProductWeekBlock> = {}): ProductWeekBlock {
  return { id: "b1", userId: AN.id, day: DAYS[0], startMin: 540, endMin: 630, title: "Khối", task: null, attendees: [], ...over };
}

function view(over: Partial<ProductWeekView> = {}): Pick<ProductWeekView, "people" | "tasks" | "blocks" | "days"> {
  return { people: [AN, BINH], tasks: [], blocks: [], days: DAYS, ...over };
}

test("taskTone: Done / 100% → done; quá hạn chưa xong → overdue; còn lại → active", () => {
  assert.equal(taskTone(task({ status: "DONE", overdue: true })), "done");
  assert.equal(taskTone(task({ progress: 100 })), "done");
  assert.equal(taskTone(task({ overdue: true })), "overdue");
  assert.equal(taskTone(task({ status: "IN_PROGRESS" })), "active");
});

test("sortTasks: chưa xong trước, quá hạn trước, hạn tăng dần (không hạn cuối), rồi mã", () => {
  const sorted = sortTasks([
    task({ id: "done", key: "APP-1", status: "DONE", deadline: "2026-10-20" }),
    task({ id: "nodl", key: "APP-2" }),
    task({ id: "late", key: "APP-3", deadline: "2026-10-30" }),
    task({ id: "soon", key: "APP-4", deadline: "2026-10-27" }),
    task({ id: "over", key: "APP-5", deadline: "2026-10-28", overdue: true }),
    task({ id: "k10", key: "APP-10", deadline: "2026-10-27" }),
  ]);
  assert.deepEqual(
    sorted.map((t) => t.id),
    ["over", "soon", "k10", "late", "nodl", "done"],
  );
});

test("averageProgress: subtask có việc cha trong danh sách không tính lại; rỗng → null", () => {
  assert.equal(averageProgress([]), null);
  const parent = task({ id: "p", progress: 50 });
  const sub = task({ kind: "subtask", id: "s", progress: 100, parent: { id: "p", key: "APP-1", title: "Cha" } });
  const orphan = task({ kind: "subtask", id: "o", progress: 20, parent: { id: "x", key: "APP-9", title: "Khác" } });
  assert.equal(averageProgress([parent, sub]), 50);
  assert.equal(averageProgress([parent, sub, orphan]), 35);
});

test("nestTasks: subtask nằm dưới việc cha khi có cả hai; mồ côi đứng riêng", () => {
  const parent = task({ id: "p", key: "APP-1" });
  const s1 = task({ kind: "subtask", id: "s1", key: "APP-1", deadline: "2026-10-30", parent: { id: "p", key: "APP-1", title: "Cha" } });
  const s2 = task({ kind: "subtask", id: "s2", key: "APP-1", deadline: "2026-10-27", parent: { id: "p", key: "APP-1", title: "Cha" } });
  const orphan = task({ kind: "subtask", id: "o", key: "APP-7", parent: { id: "zz", key: "APP-7", title: "Ngoài" } });
  const nodes = nestTasks([s1, orphan, parent, s2]);
  assert.deepEqual(
    nodes.map((n) => n.task.id),
    ["p", "o"],
  );
  assert.deepEqual(
    nodes[0].subtasks.map((t) => t.id),
    ["s2", "s1"],
  );
  assert.deepEqual(nodes[1].subtasks, []);
});

test("filterByPerson: all / chưa giao / theo người", () => {
  const tasks = [task({ id: "a" }), task({ id: "b", assignee: BINH }), task({ id: "n", assignee: null })];
  assert.equal(filterByPerson(tasks, "all").length, 3);
  assert.deepEqual(
    filterByPerson(tasks, UNASSIGNED_ROW).map((t) => t.id),
    ["n"],
  );
  assert.deepEqual(
    filterByPerson(tasks, BINH.id).map((t) => t.id),
    ["b"],
  );
});

test("buildPersonRows: khối theo người × ngày (sắp giờ), hạn chót đúng ngày, hàng Chưa giao cuối", () => {
  const t1 = task({ id: "t1", deadline: DAYS[2], progress: 40 });
  const t2 = task({ id: "t2", assignee: BINH, progress: 80, status: "DONE" });
  const t3 = task({ id: "t3", assignee: null, deadline: DAYS[4] });
  const rows = buildPersonRows(
    view({
      tasks: [t1, t2, t3],
      blocks: [
        block({ id: "late", startMin: 840, endMin: 900, task: { kind: "item", id: "t1" } }),
        block({ id: "early", startMin: 480, endMin: 540, task: { kind: "item", id: "t1" } }),
        block({ id: "b2", userId: BINH.id, day: DAYS[1], task: { kind: "item", id: "t2" } }),
        block({ id: "ghost", userId: "u-ghost" }),
        block({ id: "free", day: DAYS[3], task: { kind: "item", id: "missing" } }),
      ],
    }),
  );
  assert.deepEqual(
    rows.map((r) => r.key),
    [AN.id, BINH.id, UNASSIGNED_ROW],
  );
  const an = rows[0];
  assert.deepEqual(
    an.cells[0].blocks.map((b) => b.block.id),
    ["early", "late"],
  );
  assert.equal(an.cells[0].blocks[0].tone, "active");
  assert.equal(an.cells[3].blocks[0].task, null);
  assert.equal(an.cells[3].blocks[0].tone, null);
  assert.deepEqual(
    an.cells[2].deadlines.map((t) => t.id),
    ["t1"],
  );
  assert.equal(an.avgProgress, 40);
  assert.equal(an.scheduledMinutes, 60 + 60 + 90);
  assert.equal(rows[1].cells[1].blocks[0].tone, "done");
  assert.equal(rows[2].person, null);
  assert.deepEqual(
    rows[2].cells[4].deadlines.map((t) => t.id),
    ["t3"],
  );
  assert.ok(rows.every((r) => r.cells.length === 7));
});

test("buildPersonRows: người làm thiếu trong people được thêm; không có việc chưa giao → không có hàng Chưa giao", () => {
  const cuong = { id: "u-cuong", name: "Cường", avatarUrl: null };
  const rows = buildPersonRows(view({ people: [AN], tasks: [task({ id: "c", assignee: cuong })] }));
  assert.deepEqual(
    rows.map((r) => r.key),
    [AN.id, cuong.id],
  );
  assert.equal(rows[0].avgProgress, null);
});

test("nhãn chip khối: giờ · tên việc · %; khối không gắn việc → tên khối", () => {
  const t = task({ title: "Thiết kế", progress: 40, key: "APP-12", overdue: true });
  const chip = { block: block(), task: t, tone: taskTone(t) };
  assert.equal(compactRange(540, 630), "09:00–10:30");
  assert.equal(blockChipLabel(chip), "09:00–10:30 · Thiết kế · 40%");
  assert.match(blockChipDescription(tProductWeekModel, chip), /^APP-12 · 09:00–10:30 · Thiết kế · 40% · Quá hạn \(Cần làm\)$/);
  const free = { block: block({ title: "Họp" }), task: null, tone: null };
  assert.equal(blockChipLabel(free), "09:00–10:30 · Họp");
  assert.match(blockChipDescription(tProductWeekModel, free), /không gắn việc/);
});

test("taskItemId: subtask → việc cha; thiếu space → null", () => {
  assert.equal(taskItemId(task({ id: "w9" })), "w9");
  assert.equal(taskItemId(task({ kind: "subtask", id: "s", parent: { id: "p", key: null, title: "Cha" } })), "p");
  assert.equal(taskItemId(task({ spaceId: null })), null);
});

test("ngày: nhãn thứ + cuối tuần; hasWeekContent", () => {
  assert.deepEqual(dayHeading("2026-10-26", "vi"), { weekday: "T2", date: "26/10", long: "T2 26/10" });
  assert.equal(isWeekend("2026-10-31"), true);
  assert.equal(isWeekend("2026-11-01"), true);
  assert.equal(isWeekend("2026-10-30"), false);
  assert.equal(hasWeekContent({ tasks: [], blocks: [] }), false);
  assert.equal(hasWeekContent({ tasks: [], blocks: [block()] }), true);
});

test("buildGanttGroups: nhóm theo người, mỗi việc 1 dòng (subtask dưới cha) + khối của ĐÚNG việc theo ngày + cờ hạn", () => {
  const a = task({ id: "a", key: "APP-1", deadline: DAYS[2] });
  const sub = task({ kind: "subtask", id: "s1", key: "APP-2", parent: { id: "a", key: "APP-1", title: "A" }, assignee: AN });
  const b = task({ id: "b", key: "APP-3", assignee: BINH });
  const groups = buildGanttGroups(
    view({
      tasks: [a, sub, b],
      blocks: [
        block({ id: "k1", task: { kind: "item", id: "a" }, day: DAYS[1], startMin: 600 }),
        block({ id: "k0", task: { kind: "item", id: "a" }, day: DAYS[1], startMin: 480 }),
        // Bình làm hộ subtask của An → khối nằm ở dòng subtask, đánh dấu người làm hộ
        block({ id: "k2", userId: BINH.id, task: { kind: "subtask", id: "s1" }, day: DAYS[3] }),
      ],
    }),
  );
  assert.deepEqual(groups.map((g) => [g.key, g.taskCount, g.lines.map((l) => `${l.depth}:${l.task.id}`)]), [
    [AN.id, 2, ["0:a", "1:s1"]],
    [BINH.id, 1, ["0:b"]],
  ]);
  const lineA = groups[0].lines[0];
  assert.deepEqual(lineA.cells[1].blocks.map((c) => c.block.id), ["k0", "k1"]); // sắp theo giờ
  assert.equal(lineA.cells[2].deadline, true);
  assert.equal(lineA.cells[1].deadline, false);
  const subCell = groups[0].lines[1].cells[3].blocks[0];
  assert.deepEqual([subCell.block.id, subCell.helper?.name], ["k2", "Bình"]);
  assert.equal(lineA.cells[1].blocks[0].helper, null);
});

test("buildGanttGroups: người chỉ có khối (không được giao việc) không có nhóm; việc chưa giao → nhóm Chưa giao", () => {
  const groups = buildGanttGroups(view({ tasks: [task({ id: "x", assignee: null })], blocks: [block({ userId: BINH.id })] }));
  assert.deepEqual(groups.map((g) => g.key), [UNASSIGNED_ROW]);
});

// ---------- Sự kiện của sản phẩm + lọc theo người (2026-10-28) ----------

const CHI = { id: "u-chi", name: "Chi", avatarUrl: null };

function fullView(over: Partial<ProductWeekView> = {}): ProductWeekView {
  return {
    product: { id: "p1", name: "App" },
    products: [{ id: "p1", name: "App" }],
    weekStart: DAYS[0],
    days: DAYS,
    today: DAYS[2],
    people: [AN, BINH],
    tasks: [],
    blocks: [],
    summary: { tasks: 0, done: 0, overdue: 0, avgProgress: null, scheduledMinutes: 0 },
    sprintGoals: [],
    ...over,
  };
}

test("buildEventLines: chỉ khối không gắn việc; cùng chủ + cùng tên (không phân biệt hoa thường) = 1 dòng", () => {
  const lines = buildEventLines(
    view({
      blocks: [
        block({ id: "e2", day: DAYS[1], title: "Họp daily", attendees: [BINH] }),
        block({ id: "e1", day: DAYS[0], title: "họp DAILY ", attendees: [CHI, BINH] }),
        block({ id: "e3", day: DAYS[0], startMin: 900, endMin: 960, title: "Demo khách" }),
        block({ id: "t1", day: DAYS[0], task: { kind: "item", id: "w1" } }),
      ],
    }),
  );
  assert.deepEqual(lines.map((l) => l.title), ["họp DAILY ", "Demo khách"]);
  const daily = lines[0];
  assert.equal(daily.owner?.id, AN.id);
  assert.deepEqual(daily.attendees.map((p) => p.id), [CHI.id, BINH.id]);
  assert.deepEqual(daily.cells[0].blocks.map((b) => b.id), ["e1"]);
  assert.deepEqual(daily.cells[1].blocks.map((b) => b.id), ["e2"]);
  assert.equal(daily.minutes, 180);
  assert.equal(lines[1].cells[0].blocks[0].id, "e3");
});

test("buildEventLines: chủ lịch không có trong people → owner null; không có sự kiện → []", () => {
  assert.equal(buildEventLines(view({ people: [], blocks: [block({ id: "e1" })] }))[0].owner, null);
  assert.deepEqual(buildEventLines(view({ blocks: [block({ id: "t", task: { kind: "item", id: "w1" } })] })), []);
});

test("filterPeople: gồm người làm, chủ khối và người tham gia sự kiện, bỏ trùng, sắp tên", () => {
  const people = filterPeople(fullView({ people: [BINH], tasks: [task({ assignee: AN })], blocks: [block({ id: "e", userId: BINH.id, attendees: [CHI, AN] })] }));
  assert.deepEqual(people.map((p) => p.id), [AN.id, BINH.id, CHI.id]);
});

test("viewForPerson: 'all' giữ nguyên; người → việc PIC + khối của việc đó + sự kiện là chủ / tham gia; tổng tính lại", () => {
  const base = fullView({
    tasks: [task({ id: "w1", assignee: AN, progress: 50 }), task({ id: "w2", assignee: BINH, progress: 10, status: "DONE" })],
    blocks: [
      block({ id: "b1", userId: BINH.id, task: { kind: "item", id: "w1" } }),
      block({ id: "b2", userId: BINH.id, task: { kind: "item", id: "w2" } }),
      block({ id: "e1", userId: BINH.id, attendees: [AN] }),
      block({ id: "e2", userId: BINH.id, attendees: [CHI] }),
    ],
  });
  assert.equal(viewForPerson(base, ALL_PEOPLE), base);
  const an = viewForPerson(base, AN.id);
  assert.deepEqual(an.tasks.map((t) => t.id), ["w1"]);
  assert.deepEqual(an.blocks.map((b) => b.id), ["b1", "e1"]);
  assert.deepEqual(an.people.map((p) => p.id), [AN.id]);
  assert.equal(an.summary.tasks, 1);
  assert.equal(an.summary.avgProgress, 50);
  assert.equal(an.summary.scheduledMinutes, 180);
  assert.equal(base.tasks.length, 2, "không sửa view gốc");
  const chi = viewForPerson(base, CHI.id);
  assert.deepEqual(chi.tasks, []);
  assert.deepEqual(chi.blocks.map((b) => b.id), ["e2"]);
});

test("eventChipDescription: giờ · tên · chủ + số người tham gia", () => {
  assert.equal(eventChipDescription(tProductWeekModel, block({ id: "e", title: "Họp", attendees: [BINH, CHI] }), AN), "09:00–10:30 · Họp · An + 2 người · Bấm để xem sự kiện");
  assert.equal(eventChipDescription(tProductWeekModel, block({ id: "e", title: "Họp" }), null), "09:00–10:30 · Họp · Bấm để xem sự kiện");
});

test("createRangeForEstimate: 09:00 + ước lượng làm tròn lên 15 phút, mặc định 1 giờ, tối đa 24:00", () => {
  assert.deepEqual(createRangeForEstimate(null), { startMin: 540, endMin: 600 });
  assert.deepEqual(createRangeForEstimate(0), { startMin: 540, endMin: 600 });
  assert.deepEqual(createRangeForEstimate(120), { startMin: 540, endMin: 660 });
  assert.deepEqual(createRangeForEstimate(50), { startMin: 540, endMin: 600 });
  assert.deepEqual(createRangeForEstimate(20 * 60), { startMin: 540, endMin: 1440 });
});

test("createValuesForTask: lịch của PIC nếu xếp hộ được, không thì của người bấm; subtask giữ việc cha", () => {
  const ctx = { me: { id: "u-me" }, viewable: [{ id: "u-me", canManage: true }, { id: "u-an", canManage: true }, { id: "u-binh", canManage: false }] };
  assert.equal(createValuesForTask(task({ assignee: AN }), "2026-10-28", ctx).ownerId, "u-an");
  assert.equal(createValuesForTask(task({ assignee: BINH }), "2026-10-28", ctx).ownerId, "u-me");
  assert.equal(createValuesForTask(task({ assignee: null }), "2026-10-28", ctx).ownerId, "u-me");
  const sub = createValuesForTask(task({ kind: "subtask", parent: { id: "p", key: "APP-1", title: "Cha" } }), "2026-10-28", ctx);
  assert.equal(sub.task.kind, "subtask");
  assert.equal(sub.task.parent?.id, "p");
  assert.equal(sub.day, "2026-10-28");
});
