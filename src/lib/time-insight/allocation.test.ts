// node:test — chạy: npx tsx --tsconfig tsconfig.json --test src/lib/time-insight/*.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildAllocation, classifyBlock, kindOfTypeName, taskLinkedMinutes, type InsightBlock } from "@/lib/time-insight/allocation";
import { monthWeeks } from "@/lib/time-insight/month";

const h = (hh: number, mm = 0) => hh * 60 + mm;

function block(over: Partial<InsightBlock> & Pick<InsightBlock, "id">): InsightBlock {
  return { ownerId: "u1", pieces: [], kind: "event", task: null, product: null, ...over };
}

const task = (id: string, kind: "item" | "subtask" = "item") => ({ kind, id, key: `K-${id}`, title: `Việc ${id}`, status: "IN_PROGRESS", progress: 40 });
const P1 = { id: "p1", name: "Arena App" };
const P2 = { id: "p2", name: "Scoreboard" };

test("kindOfTypeName + classifyBlock", () => {
  assert.equal(kindOfTypeName("Story"), "story");
  assert.equal(kindOfTypeName(" user story "), "story");
  assert.equal(kindOfTypeName("Task"), "task");
  assert.equal(kindOfTypeName("BUG"), "bug");
  assert.equal(kindOfTypeName("Lead"), "other");
  assert.equal(kindOfTypeName(null), "other");
  assert.equal(classifyBlock({ hidden: true, subtask: false, workItemType: "Task", linked: true, attendeeCount: 0 }), "busy");
  assert.equal(classifyBlock({ hidden: false, subtask: true, workItemType: "Story", linked: true, attendeeCount: 0 }), "subtask");
  assert.equal(classifyBlock({ hidden: false, subtask: false, workItemType: "Bug", linked: true, attendeeCount: 0 }), "bug");
  assert.equal(classifyBlock({ hidden: false, subtask: false, workItemType: null, linked: false, attendeeCount: 2 }), "event");
  assert.equal(classifyBlock({ hidden: false, subtask: false, workItemType: null, linked: false, attendeeCount: 0 }), "logged");
});

test("buildAllocation: tổng theo loại, theo tuần, sản phẩm, top việc", () => {
  const weeks = monthWeeks("2026-10");
  const blocks: InsightBlock[] = [
    block({ id: "b1", kind: "story", task: task("a"), product: P1, pieces: [{ day: "2026-10-01", startMin: h(9), endMin: h(11) }] }),
    block({ id: "b2", kind: "story", task: task("a"), product: P1, pieces: [{ day: "2026-10-06", startMin: h(9), endMin: h(10) }] }),
    block({ id: "b3", kind: "subtask", task: task("s", "subtask"), product: P2, pieces: [{ day: "2026-10-06", startMin: h(13, 30), endMin: h(17, 30) }] }),
    // Họp chồng giờ với b2 — vẫn cộng đủ.
    block({ id: "b4", kind: "event", pieces: [{ day: "2026-10-06", startMin: h(9, 30), endMin: h(10, 30) }] }),
    block({ id: "b5", kind: "busy", pieces: [{ day: "2026-10-30", startMin: h(8), endMin: h(8, 30) }] }),
    // Khối qua nửa đêm (2 mảnh) — 2 tuần khác nhau.
    block({ id: "b6", kind: "task", task: task("t"), product: P2, pieces: [{ day: "2026-10-04", startMin: h(23), endMin: 1440 }, { day: "2026-10-05", startMin: 0, endMin: h(1) }] }),
    block({ id: "empty", kind: "task", task: task("x"), pieces: [] }),
    // Việc tự log (không gắn việc, không mời ai) — tính là làm việc.
    block({ id: "b7", kind: "logged", pieces: [{ day: "2026-10-07", startMin: h(14), endMin: h(15, 30) }] }),
  ];
  const a = buildAllocation(blocks, weeks, 2);
  assert.equal(a.totalMinutes, 120 + 60 + 240 + 60 + 30 + 120 + 90);
  assert.equal(a.byKind.story, 180);
  assert.equal(a.byKind.subtask, 240);
  assert.equal(a.byKind.task, 120);
  assert.equal(a.byKind.event, 60);
  assert.equal(a.byKind.busy, 30);
  assert.equal(a.byKind.logged, 90);
  assert.equal(taskLinkedMinutes(a.byKind), 630);
  assert.equal(a.blockCount, 7);
  // Tuần 1 (1–4/10): b1 120 + b6 60 · tuần 2 (5–11/10): b2 60 + b3 240 + b4 60 + b6 60 + b7 90.
  assert.equal(a.byWeek[0].totalMinutes, 180);
  assert.equal(a.byWeek[1].totalMinutes, 510);
  assert.equal(a.byWeek[1].byKind.logged, 90);
  assert.equal(a.byWeek[1].byKind.task, 60);
  assert.equal(a.byWeek[4].byKind.busy, 30);
  assert.deepEqual(
    a.byProduct.map((p) => [p.name, p.minutes]),
    [
      ["Scoreboard", 360],
      ["Arena App", 180],
      ["Không thuộc sản phẩm", 150],
      ["Bận (không xem được)", 30],
    ],
  );
  assert.equal(a.taskCount, 3);
  assert.deepEqual(
    a.topTasks.map((t) => [t.id, t.minutes, t.timeKind]),
    [
      ["s", 240, "subtask"],
      ["a", 180, "story"],
    ],
  );
});

test("buildAllocation: tháng trống", () => {
  // 1/2/2026 là CN → tuần đầu chỉ 1 ngày: 5 tuần.
  const a = buildAllocation([], monthWeeks("2026-02"));
  assert.equal(a.totalMinutes, 0);
  assert.equal(a.byWeek.length, 5);
  assert.deepEqual(a.byProduct, []);
  assert.deepEqual(a.topTasks, []);
});
