// node:test — chạy: npx tsx --test src/lib/work-week/burndown.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { weekBurndown, weekPercent, weekUnits, weekWorkUnits } from "@/lib/work-week/burndown";
import { parseWorkDays } from "@/lib/calendar-periods";
import type { WeekTask } from "@/lib/work-week/types";

// Tuần T2 02/11/2026 → CN 08/11/2026.
const DAYS = ["2026-11-02", "2026-11-03", "2026-11-04", "2026-11-05", "2026-11-06", "2026-11-07", "2026-11-08"];

type T = Pick<WeekTask, "kind" | "id" | "parent" | "progress" | "history" | "startPercent"> & { weightMinutes?: number };
const task = (id: string, progress: number, percents: (number | null)[] = [], over: Partial<T> = {}): T => ({
  kind: "item",
  id,
  parent: null,
  progress,
  startPercent: 0,
  history: DAYS.map((date, i) => ({ date, percent: percents[i] ?? null, spentMinutes: null })),
  ...over,
});

test("US = trung bình 3 subtask (100 / 50 / 50 → 67); subtask cùng tuần không tính lại", () => {
  const us = task("us", 67);
  const subs = [100, 50, 50].map((p, i) => task(`s${i}`, p, [], { kind: "subtask", parent: { id: "us", key: "A-1", title: "US" } }));
  assert.deepEqual(weekUnits([us, ...subs]).map((t) => t.id), ["us"]);
  assert.equal(weekPercent([us, ...subs]), 67);
  // Subtask mà việc cha KHÔNG trong tuần → là 1 đơn vị riêng
  const lone = task("s9", 40, [], { kind: "subtask", parent: { id: "other", key: "B-1", title: "x" } });
  assert.equal(weekPercent([us, lone]), 54);
  assert.equal(weekPercent([]), null);
});

test("burndown: còn lại cuối từng ngày, hôm nay = % hiện tại, tương lai null; nhịp theo ngày làm việc T2–T7", () => {
  const a = task("a", 60, [0, 20, 40]);
  const b = task("b", 10, [null, 0, 10]);
  const bd = weekBurndown([a, b], DAYS, "2026-11-05");
  assert.deepEqual(bd.points.map((p) => p.remaining), [100, 90, 75, 65, null, null, null]);
  // 6 ngày làm việc: 100 → 83 → 67 → 50 → 33 → 17 → 0, CN giữ 0
  assert.deepEqual(bd.points.map((p) => p.ideal), [83, 67, 50, 33, 17, 0, 0]);
  assert.equal(bd.done, 35);
  assert.equal(bd.expected, 67); // hết T5 nên xong 4/6
});

test("lịch làm việc khác (T2–T6) · tuần chưa tới · tuần đã qua", () => {
  const cal = parseWorkDays("1,2,3,4,5");
  assert.deepEqual(weekBurndown([task("a", 0)], DAYS, "2026-11-05", cal).points.map((p) => p.ideal), [80, 60, 40, 20, 0, 0, 0]);
  const future = weekBurndown([task("a", 0)], DAYS, "2026-10-30");
  assert.ok(future.points.every((p) => p.remaining === null));
  assert.equal(future.expected, null);
  const past = weekBurndown([task("a", 100, [10, 20, 30, 40, 50, 100, 100])], DAYS, "2026-11-20");
  assert.equal(past.points[6].remaining, 0);
  assert.equal(past.expected, 100);
});

test("chỉ tính phần làm trong tuần: mốc = % lúc vào tuần; xong từ trước tuần → không tính; mở lại → mốc = % hiện tại", () => {
  // Vào tuần 60%, nay 80% → làm được 50% phần còn lại của tuần
  const carried = task("a", 80, [60, 70], { startPercent: 60 });
  assert.equal(weekPercent([carried]), 50);
  // Xong từ tuần trước (mốc 100) → không phải việc của tuần
  const doneBefore = task("b", 100, [100], { startPercent: 100 });
  assert.deepEqual(weekWorkUnits([carried, doneBefore]).map((t) => t.id), ["a"]);
  assert.equal(weekPercent([carried, doneBefore]), 50);
  assert.equal(weekPercent([doneBefore]), null);
  // Mở lại (mốc 100, nay 40) → còn 60 phải làm, chưa làm được gì
  assert.equal(weekPercent([task("c", 40, [], { startPercent: 100 })]), 0);
  // Hạ % xuống dưới mốc → 0, không âm
  assert.equal(weekPercent([task("d", 30, [], { startPercent: 50 })]), 0);
});

test("burndown theo phần trong tuần: thứ 2 chưa làm gì → còn 100%; ngày chưa có số → giữ mốc", () => {
  const a = task("a", 60, [], { startPercent: 60 });
  const b = task("b", 100, [100], { startPercent: 100 });
  const monday = weekBurndown([a, b], DAYS, "2026-11-02");
  assert.equal(monday.done, 0);
  assert.equal(monday.points[0].remaining, 100);
  // T2 lên 70 (snapshot), T3 hôm nay 80 → 25%, 50%
  const c = task("c", 80, [70, null], { startPercent: 60 });
  const bd = weekBurndown([c], DAYS, "2026-11-03");
  assert.deepEqual(bd.points.slice(0, 3).map((p) => p.remaining), [75, 50, null]);
  // Không có số ngày qua → coi như vẫn ở mốc
  assert.equal(weekBurndown([task("d", 80, [], { startPercent: 60 })], DAYS, "2026-11-03").points[0].remaining, 100);
});

test("QMSDEV-55: % tuần có trọng số giờ ước tính (AC1–AC3, AC6)", () => {
  const a = task("a", 50, [], { weightMinutes: 480 });
  const b = task("b", 100, [], { weightMinutes: 120 });
  assert.equal(weekPercent([a, b]), 60);
  // AC2: việc không giờ không làm đổi %
  assert.equal(weekPercent([a, b, task("c", 0)]), 60);
  // AC3: không việc nào có giờ → trung bình cộng như cũ
  assert.equal(weekPercent([task("x", 0), task("y", 100)]), 50);
  // AC6: burndown hôm nay còn lại 40
  const bd = weekBurndown([a, b], DAYS, "2026-11-05");
  assert.equal(bd.points[3].remaining, 40);
});
