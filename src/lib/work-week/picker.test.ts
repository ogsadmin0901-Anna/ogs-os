// node:test — chạy: npx tsx --test src/lib/work-week/picker.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { pickWeekTasks } from "@/lib/work-week/picker";
import type { WeekTask } from "@/lib/work-week/types";

const task = (over: Partial<WeekTask>): WeekTask => ({
  kind: "item",
  id: "w1",
  key: "APP-1",
  title: "Việc",
  spaceId: "s",
  spaceName: "S",
  parent: null,
  status: "TODO",
  deadline: null,
  estimateMinutes: 90,
  spentMinutes: 30,
  upcomingMinutes: 60,
  checklist: null,
  checklistItems: [],
  progress: 0,
  progressSource: "status",
  manualProgress: null,
  history: [],
  startPercent: 0,
  canEdit: true,
  reasons: ["deadline"],
  ...over,
});

test("chỉ việc chưa xong của tuần; tìm bỏ dấu theo tên / mã / việc cha; giới hạn số dòng", () => {
  const tasks = [
    task({ id: "a", key: "APP-1", title: "Thêm db môi trường production" }),
    task({ id: "b", key: "APP-2", title: "Đã xong", status: "DONE" }),
    task({ id: "c", kind: "subtask", key: "APP-3", title: "Chuẩn bị test", parent: { id: "p", key: "APP-9", title: "Triển khai prod" } }),
  ];
  assert.deepEqual(pickWeekTasks(tasks, "", 10).map((t) => t.id), ["a", "c"]);
  assert.deepEqual(pickWeekTasks(tasks, "moi truong", 10).map((t) => t.id), ["a"]);
  assert.deepEqual(pickWeekTasks(tasks, "app-3", 10).map((t) => t.id), ["c"]);
  assert.deepEqual(pickWeekTasks(tasks, "trien khai", 10).map((t) => t.id), ["c"]); // theo tên việc cha
  assert.deepEqual(pickWeekTasks(tasks, "", 1).map((t) => t.id), ["a"]);
  const c = pickWeekTasks(tasks, "", 10)[1];
  assert.deepEqual([c.kind, c.parent?.id, c.estimate], ["subtask", "p", 1.5]);
});
