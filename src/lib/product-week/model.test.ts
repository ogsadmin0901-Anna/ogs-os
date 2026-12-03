// node:test — chạy: npx tsx --tsconfig tsconfig.json --test src/lib/product-week/model.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { vnInstant } from "@/lib/calendar-time";
import {
  blockMinutes,
  collectPeople,
  isOverdue,
  minutesByTask,
  pickProduct,
  placeBlockSpan,
  productUnits,
  resolveBlockTask,
  sortProductTasks,
  summarizeProductWeek,
  taskRefKey,
} from "@/lib/product-week/model";
import type { ProductWeekBlock, ProductWeekTask } from "@/lib/product-week/types";

const TODAY = "2026-10-21";

function task(over: Partial<ProductWeekTask> & Pick<ProductWeekTask, "id">): ProductWeekTask {
  return {
    kind: "item",
    key: null,
    title: over.id,
    status: "TODO",
    type: null,
    parent: null,
    spaceId: "s1",
    assignee: null,
    deadline: null,
    progress: 0,
    estimateMinutes: null,
    weekMinutes: 0,
    reasons: ["sprint"],
    overdue: false,
    product: null,
    ...over,
  };
}

function block(over: Partial<ProductWeekBlock> & Pick<ProductWeekBlock, "id">): ProductWeekBlock {
  return { userId: "u1", day: TODAY, startMin: 540, endMin: 600, title: "x", task: null, attendees: [], ...over };
}

// ---------- placeBlockSpan ----------

test("placeBlockSpan: giờ VN, phút trong ngày", () => {
  assert.deepEqual(placeBlockSpan(vnInstant("2026-10-20", 9 * 60), vnInstant("2026-10-20", 10 * 60 + 30)), {
    day: "2026-10-20",
    startMin: 540,
    endMin: 630,
  });
});

test("placeBlockSpan: kết thúc đúng 00:00 hôm sau → 1440 cùng ngày", () => {
  assert.deepEqual(placeBlockSpan(vnInstant("2026-10-20", 23 * 60), vnInstant("2026-10-21", 0)), {
    day: "2026-10-20",
    startMin: 1380,
    endMin: 1440,
  });
});

test("placeBlockSpan: vắt qua nửa đêm → kẹp về ngày bắt đầu (24:00)", () => {
  assert.deepEqual(placeBlockSpan(vnInstant("2026-10-20", 23 * 60), vnInstant("2026-10-21", 2 * 60)), {
    day: "2026-10-20",
    startMin: 1380,
    endMin: 1440,
  });
});

test("placeBlockSpan: endAt trước startAt → 0 phút, không âm", () => {
  const span = placeBlockSpan(vnInstant("2026-10-20", 600), vnInstant("2026-10-20", 540));
  assert.equal(span.endMin, span.startMin);
  assert.equal(blockMinutes(span), 0);
});

test("placeBlockSpan: 00:30 VN = 17:30 UTC hôm trước vẫn là ngày VN", () => {
  const span = placeBlockSpan(new Date("2026-10-19T17:30:00Z"), new Date("2026-10-19T18:30:00Z"));
  assert.deepEqual(span, { day: "2026-10-20", startMin: 30, endMin: 90 });
});

// ---------- resolveBlockTask / minutesByTask ----------

test("resolveBlockTask: subtask ưu tiên, rơi về việc, không thuộc danh sách → null", () => {
  const known = { itemIds: new Set(["i1"]), subtaskIds: new Set(["s1"]) };
  assert.deepEqual(resolveBlockTask({ workItemId: "i1", subtaskId: "s1" }, known), { kind: "subtask", id: "s1" });
  assert.deepEqual(resolveBlockTask({ workItemId: "i1", subtaskId: "sX" }, known), { kind: "item", id: "i1" });
  assert.deepEqual(resolveBlockTask({ workItemId: "i1", subtaskId: null }, known), { kind: "item", id: "i1" });
  assert.equal(resolveBlockTask({ workItemId: "iX", subtaskId: null }, known), null);
  assert.equal(resolveBlockTask({ workItemId: null, subtaskId: null }, known), null);
});

test("minutesByTask: cộng theo việc, khối subtask không cộng vào việc cha, khối không gắn việc bỏ qua", () => {
  const totals = minutesByTask([
    block({ id: "b1", task: { kind: "item", id: "i1" }, startMin: 540, endMin: 600 }),
    block({ id: "b2", task: { kind: "item", id: "i1" }, startMin: 660, endMin: 690 }),
    block({ id: "b3", task: { kind: "subtask", id: "s1" }, startMin: 540, endMin: 660 }),
    block({ id: "b4", task: null, startMin: 0, endMin: 1440 }),
  ]);
  assert.equal(totals.get(taskRefKey("item", "i1")), 90);
  assert.equal(totals.get(taskRefKey("subtask", "s1")), 120);
  assert.equal(totals.size, 2);
});

// ---------- isOverdue ----------

test("isOverdue: hạn trước hôm nay + chưa xong", () => {
  assert.equal(isOverdue("2026-10-20", "IN_PROGRESS", TODAY), true);
  assert.equal(isOverdue("2026-10-20", "DONE", TODAY), false);
  assert.equal(isOverdue(TODAY, "TODO", TODAY), false);
  assert.equal(isOverdue("2026-10-22", "TODO", TODAY), false);
  assert.equal(isOverdue(null, "TODO", TODAY), false);
});

// ---------- summarizeProductWeek ----------

test("summarizeProductWeek: rỗng → avgProgress null, mọi số 0", () => {
  assert.deepEqual(summarizeProductWeek([], []), { tasks: 0, done: 0, overdue: 0, avgProgress: null, scheduledMinutes: 0 });
});

test("summarizeProductWeek: subtask có việc cha trong danh sách không tính lại vào TB %", () => {
  const parent = { id: "i1", key: "APP-1", title: "US" };
  const tasks = [
    task({ id: "i1", progress: 50 }),
    task({ id: "s1", kind: "subtask", parent, progress: 100, status: "DONE" }),
    task({ id: "s2", kind: "subtask", parent, progress: 0 }),
    task({ id: "i2", progress: 0, overdue: true }),
    task({ id: "s3", kind: "subtask", parent: { id: "iX", key: null, title: "khác" }, progress: 40 }),
  ];
  const summary = summarizeProductWeek(tasks, [block({ id: "b1", startMin: 540, endMin: 600 }), block({ id: "b2", startMin: 600, endMin: 615 })]);
  assert.equal(summary.tasks, 5);
  assert.equal(summary.done, 1);
  assert.equal(summary.overdue, 1);
  // Đơn vị: i1 (50), i2 (0), s3 (40) → 30.
  assert.equal(summary.avgProgress, 30);
  assert.equal(summary.scheduledMinutes, 75);
});

test("productUnits: chỉ subtask mồ côi được giữ", () => {
  const parent = { id: "i1", key: null, title: "US" };
  const units = productUnits([task({ id: "i1" }), task({ id: "s1", kind: "subtask", parent }), task({ id: "s2", kind: "subtask", parent: { ...parent, id: "i9" } })]);
  assert.deepEqual(units.map((t) => t.id), ["i1", "s2"]);
});

test("summarizeProductWeek: làm tròn TB %", () => {
  const summary = summarizeProductWeek([task({ id: "a", progress: 33 }), task({ id: "b", progress: 34 }), task({ id: "c", progress: 34 })], []);
  assert.equal(summary.avgProgress, 34);
});

// ---------- sortProductTasks ----------

test("sortProductTasks: chưa xong → quá hạn → hạn sớm (không hạn cuối) → mã số tự nhiên → tên; không sửa đầu vào", () => {
  const input = [
    task({ id: "done", status: "DONE", deadline: "2026-10-01", overdue: false }),
    task({ id: "nodl", key: "APP-1" }),
    task({ id: "late", deadline: "2026-10-22" }),
    task({ id: "over", deadline: "2026-10-25", overdue: true }),
    task({ id: "early", deadline: "2026-10-21", key: "APP-10" }),
    task({ id: "early2", deadline: "2026-10-21", key: "APP-9" }),
    task({ id: "nokey", deadline: "2026-10-21", key: null }),
  ];
  const before = input.map((t) => t.id);
  const sorted = sortProductTasks(input);
  assert.deepEqual(sorted.map((t) => t.id), ["over", "early2", "early", "nokey", "late", "nodl", "done"]);
  assert.deepEqual(input.map((t) => t.id), before);
});

test("sortProductTasks: cùng mọi thứ → tên (vi) rồi id, ổn định", () => {
  const sorted = sortProductTasks([task({ id: "b", title: "Ánh" }), task({ id: "a", title: "Ánh" }), task({ id: "c", title: "An" })]);
  assert.deepEqual(sorted.map((t) => t.id), ["c", "a", "b"]);
});

// ---------- collectPeople ----------

test("collectPeople: bỏ trùng + null, sắp tên tiếng Việt", () => {
  const people = collectPeople([
    { id: "2", name: "Đức", avatarUrl: null },
    null,
    { id: "1", name: "An", avatarUrl: "a.png" },
    undefined,
    { id: "2", name: "Đức", avatarUrl: null },
    { id: "3", name: "Bình", avatarUrl: null },
  ]);
  assert.deepEqual(people.map((p) => p.id), ["1", "3", "2"]);
});

// ---------- pickProduct ----------

const PRODUCTS = [{ id: "a", name: "A" }, { id: "b", name: "B" }, { id: "c", name: "C" }];

test("pickProduct: id hợp lệ → giữ nguyên dù sản phẩm khác nhiều việc hơn", () => {
  assert.equal(pickProduct(PRODUCTS, "a", new Map([["b", 10]]))?.id, "a");
});

test("pickProduct: thiếu / sai id → nhiều việc nhất, hoà → theo thứ tự danh sách", () => {
  assert.equal(pickProduct(PRODUCTS, null, new Map([["b", 3], ["c", 5]]))?.id, "c");
  assert.equal(pickProduct(PRODUCTS, "zzz", new Map([["b", 5], ["c", 5]]))?.id, "b");
});

test("pickProduct: không ai có việc → sản phẩm đầu; danh sách rỗng → null", () => {
  assert.equal(pickProduct(PRODUCTS, undefined, new Map())?.id, "a");
  assert.equal(pickProduct([], "a", new Map([["a", 1]])), null);
});
