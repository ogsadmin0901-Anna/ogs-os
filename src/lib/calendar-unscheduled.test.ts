// node:test — chạy: npx tsx --test src/lib/calendar-unscheduled.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  computeUnscheduled,
  isOwnUnitUnscheduled,
  isPlanningWeek,
  isUnscheduled,
  planFromWeekTasks,
  signalsFromBlocks,
  signalsFromWeekTasks,
  unitOf,
  type BlockLinkLike,
  type PlanTaskRef,
  type WeekTaskLike,
} from "@/lib/calendar-unscheduled";

const WEEK = "2030-02-04"; // T2
const ME = "u-me";
const VN_OFFSET_MS = 7 * 3_600_000;
const vnIso = (ymd: string, hour: number) => new Date(Date.parse(`${ymd}T00:00:00.000Z`) - VN_OFFSET_MS + hour * 3_600_000).toISOString();

const block = (over: Partial<BlockLinkLike> & { day?: string; hour?: number }): BlockLinkLike => ({
  startAt: vnIso(over.day ?? "2030-02-05", over.hour ?? 9),
  user: over.user ?? { id: ME },
  workItem: over.workItem ?? null,
  subtask: over.subtask ?? null,
});

const item = (id: string): PlanTaskRef => ({ kind: "item", id, parentId: null });
const sub = (id: string, parentId: string): PlanTaskRef => ({ kind: "subtask", id, parentId });
const none = { items: new Set<string>(), subtasks: new Set<string>() };

test("việc không có khối nào trong tuần → chưa xếp lịch; có khối → đã xếp", () => {
  const state = computeUnscheduled([item("a"), item("b")], { items: new Set(["b"]), subtasks: new Set() });
  assert.deepEqual([...state.unscheduled], ["item:a"]);
  assert.equal(isUnscheduled(state, { kind: "item", id: "a" }), true);
  assert.equal(isUnscheduled(state, { kind: "item", id: "b" }), false);
  // Không thuộc kế hoạch tuần → không cảnh báo.
  assert.equal(isUnscheduled(state, { kind: "item", id: "zzz" }), false);
  assert.equal(unitOf(state, { id: "zzz" }), null);
});

test("subtask gộp vào việc cha: khối của 1 subtask bất kỳ = việc cha đã xếp", () => {
  const plan = [item("us"), sub("s1", "us"), sub("s2", "us")];
  const before = computeUnscheduled(plan, none);
  // 1 đơn vị (US), không đếm subtask riêng.
  assert.equal(before.unscheduled.size, 1);
  assert.equal(isUnscheduled(before, { kind: "subtask", id: "s2", parentId: "us" }), true);
  assert.equal(isOwnUnitUnscheduled(before, { kind: "subtask", id: "s2", parentId: "us" }), false);
  assert.equal(isOwnUnitUnscheduled(before, { kind: "item", id: "us" }), true);
  // Khối gắn subtask mang workItemId = việc cha → signals.items có "us".
  const signals = signalsFromBlocks([block({ workItem: { id: "us" }, subtask: { id: "s1" } })], ME, WEEK);
  const after = computeUnscheduled(plan, signals);
  assert.equal(after.unscheduled.size, 0);
  assert.equal(isUnscheduled(after, { kind: "subtask", id: "s2", parentId: "us" }), false);
});

test("subtask của việc cha KHÔNG thuộc kế hoạch → tự là 1 đơn vị, chỉ tính khối của chính nó", () => {
  const plan = [sub("s1", "other-parent")];
  assert.equal(computeUnscheduled(plan, none).unscheduled.size, 1);
  // Khối gắn việc cha (không phải subtask) không tính cho subtask.
  const parentOnly = signalsFromBlocks([block({ workItem: { id: "other-parent" } })], ME, WEEK);
  assert.equal(isUnscheduled(computeUnscheduled(plan, parentOnly), { kind: "subtask", id: "s1", parentId: "other-parent" }), true);
  const own = signalsFromBlocks([block({ workItem: { id: "other-parent" }, subtask: { id: "s1" } })], ME, WEEK);
  assert.equal(computeUnscheduled(plan, own).unscheduled.size, 0);
});

test("chip / dòng subtask mà việc cha chưa xếp → cũng báo (qua việc cha), kể cả subtask không nằm trong kế hoạch", () => {
  const state = computeUnscheduled([item("us")], none);
  assert.equal(isUnscheduled(state, { kind: "subtask", id: "not-in-plan", parentId: "us" }), true);
});

test("signalsFromBlocks: chỉ khối của chính người đó và bắt đầu trong tuần (giờ VN)", () => {
  const signals = signalsFromBlocks(
    [
      block({ workItem: { id: "other-user" }, user: { id: "u-other" } }),
      block({ workItem: { id: "prev-week" }, day: "2030-02-03", hour: 23 }),
      block({ workItem: { id: "next-week" }, day: "2030-02-11", hour: 0 }),
      block({ workItem: { id: "sunday-late" }, day: "2030-02-10", hour: 23 }),
      block({ workItem: { id: "monday-early" }, day: "2030-02-04", hour: 0 }),
      block({}), // sự kiện tự do
    ],
    ME,
    WEEK,
  );
  assert.deepEqual([...signals.items].sort(), ["monday-early", "sunday-late"]);
  assert.equal(signals.subtasks.size, 0);
});

test("isPlanningWeek: tuần đang chạy / tương lai → có cảnh báo; tuần đã qua → không", () => {
  assert.equal(isPlanningWeek(WEEK, "2030-02-04"), true);
  assert.equal(isPlanningWeek(WEEK, "2030-02-10"), true);
  assert.equal(isPlanningWeek(WEEK, "2030-01-01"), true);
  assert.equal(isPlanningWeek(WEEK, "2030-02-11"), false);
});

const weekTask = (over: Partial<WeekTaskLike> & Pick<WeekTaskLike, "id">): WeekTaskLike => ({
  kind: "item",
  parent: null,
  status: "TODO",
  progress: 0,
  reasons: ["deadline"],
  ...over,
});

test("planFromWeekTasks: chỉ việc chưa xong có hạn chót / sprint trong tuần (không tính chỉ-vì-có-lịch / xong)", () => {
  const plan = planFromWeekTasks([
    weekTask({ id: "deadline" }),
    weekTask({ id: "sprint", reasons: ["sprint", "scheduled"] }),
    weekTask({ id: "only-scheduled", reasons: ["scheduled"] }),
    weekTask({ id: "done", status: "DONE", reasons: ["deadline", "done"] }),
    weekTask({ id: "cancelled", status: "CANCELLED", reasons: ["deadline"] }),
    weekTask({ id: "full", progress: 100 }),
    weekTask({ id: "s1", kind: "subtask", parent: { id: "deadline" } }),
  ]);
  assert.deepEqual(plan, [
    { kind: "item", id: "deadline", parentId: null },
    { kind: "item", id: "sprint", parentId: null },
    { kind: "subtask", id: "s1", parentId: "deadline" },
  ]);
});

test("tab Công việc tuần: lý do 'Có lịch' = đã xếp; subtask gộp vào việc cha", () => {
  const tasks = [
    weekTask({ id: "a" }),
    weekTask({ id: "b", reasons: ["sprint", "scheduled"] }),
    weekTask({ id: "s-a", kind: "subtask", parent: { id: "a" }, reasons: ["deadline"] }),
    weekTask({ id: "s-x", kind: "subtask", parent: { id: "x" }, reasons: ["sprint", "scheduled"] }),
  ];
  const state = computeUnscheduled(planFromWeekTasks(tasks), signalsFromWeekTasks(tasks));
  assert.deepEqual([...state.unscheduled], ["item:a"]);
  assert.equal(isUnscheduled(state, { kind: "subtask", id: "s-a", parentId: "a" }), true);
  assert.equal(isUnscheduled(state, { kind: "subtask", id: "s-x", parentId: "x" }), false);
});
