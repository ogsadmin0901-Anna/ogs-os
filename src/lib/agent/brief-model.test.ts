import { test } from "node:test";
import assert from "node:assert/strict";
import {
  classifyOpenItem,
  countSprintItems,
  doneWindowStart,
  isOverdueItem,
  lastActivity,
  sprintPace,
  summarizeWorkload,
} from "./brief-model";

const d = (s: string) => new Date(`${s}T00:00:00Z`);
const person = (username: string) => ({ name: username.toUpperCase(), username });

test("countSprintItems: đếm theo trạng thái + điểm", () => {
  const counts = countSprintItems([
    { status: "DONE", points: 3 },
    { status: "IN_PROGRESS", points: 5 },
    { status: "TODO", points: 0 },
    { status: "DONE", points: 2 },
  ]);
  assert.deepEqual(counts, { total: 4, done: 2, inProgress: 1, todo: 1, points: 10, donePoints: 5 });
});

test("sprintPace: sáng ngày đầu chưa tính ngày nào trôi qua", () => {
  const counts = countSprintItems([{ status: "TODO", points: 0 }]);
  const pace = sprintPace({ startDate: d("2026-11-02"), endDate: d("2026-11-08") }, counts, d("2026-11-02"));
  assert.deepEqual(pace, { daysTotal: 7, daysElapsed: 0, timePct: 0, donePct: 0, pace: "not-started" });
});

test("sprintPace: xong ít hơn thời gian đã qua quá 15 điểm % → chậm", () => {
  const items = [{ status: "DONE", points: 0 }, ...Array.from({ length: 9 }, () => ({ status: "TODO", points: 0 }))];
  const pace = sprintPace({ startDate: d("2026-11-02"), endDate: d("2026-11-08") }, countSprintItems(items), d("2026-11-06"));
  assert.equal(pace.daysElapsed, 4);
  assert.equal(pace.timePct, 57);
  assert.equal(pace.donePct, 10);
  assert.equal(pace.pace, "behind");
});

test("sprintPace: trong ngưỡng → kịp; quá ngày kết thúc mà chưa đóng → hết hạn", () => {
  const half = [
    { status: "DONE", points: 0 },
    { status: "TODO", points: 0 },
  ];
  const sprint = { startDate: d("2026-11-02"), endDate: d("2026-11-08") };
  assert.equal(sprintPace(sprint, countSprintItems(half), d("2026-11-06")).pace, "on-track");
  const ended = sprintPace(sprint, countSprintItems(half), d("2026-11-10"));
  assert.equal(ended.pace, "ended");
  assert.equal(ended.daysElapsed, 7);
});

test("sprintPace: sprint không có ngày / không có việc", () => {
  assert.equal(sprintPace({ startDate: null, endDate: null }, countSprintItems([]), d("2026-11-05")).pace, "no-dates");
  assert.equal(sprintPace({ startDate: d("2026-11-02"), endDate: d("2026-11-08") }, countSprintItems([]), d("2026-11-05")).donePct, null);
});

test("isOverdueItem: chưa xong và hạn trước hôm nay", () => {
  const today = d("2026-11-05");
  assert.equal(isOverdueItem({ status: "TODO", deadline: d("2026-11-04") }, today), true);
  assert.equal(isOverdueItem({ status: "TODO", deadline: d("2026-11-05") }, today), false);
  assert.equal(isOverdueItem({ status: "DONE", deadline: d("2026-11-01") }, today), false);
  assert.equal(isOverdueItem({ status: "IN_PROGRESS", deadline: null }, today), false);
});

test("lastActivity: mới nhất giữa sửa việc, bình luận, việc con", () => {
  const at = lastActivity({
    updatedAt: new Date("2026-11-01T01:00:00Z"),
    comments: [{ createdAt: new Date("2026-11-03T01:00:00Z") }],
    subtasks: [{ updatedAt: new Date("2026-11-02T01:00:00Z") }],
  });
  assert.equal(at.toISOString(), "2026-11-03T01:00:00.000Z");
  assert.equal(lastActivity({ updatedAt: new Date("2026-11-01T01:00:00Z"), comments: [], subtasks: [] }).toISOString(), "2026-11-01T01:00:00.000Z");
});

test("classifyOpenItem: chờ người (nhãn ai:*) ưu tiên hơn đứng im", () => {
  const now = new Date("2026-11-05T01:00:00Z");
  const old = new Date("2026-11-01T01:00:00Z");
  assert.deepEqual(classifyOpenItem({ status: "IN_PROGRESS", aiState: "ai:cho-test", lastActivityAt: old }, now), { kind: "waiting", days: 4 });
  assert.deepEqual(classifyOpenItem({ status: "IN_PROGRESS", aiState: null, lastActivityAt: old }, now), { kind: "stale", days: 4 });
  // DEV-AI hỏi PM-AI: chờ bot, không phải chờ người → chỉ tính đứng im.
  assert.deepEqual(classifyOpenItem({ status: "IN_PROGRESS", aiState: "ai:dev-cho-tra-loi", lastActivityAt: old }, now), { kind: "stale", days: 4 });
  // Mới đụng hôm qua → chưa tính.
  assert.equal(classifyOpenItem({ status: "IN_PROGRESS", aiState: null, lastActivityAt: new Date("2026-11-03T02:00:00Z") }, now), null);
  // TO DO chưa ai làm không phải "đứng im".
  assert.equal(classifyOpenItem({ status: "TODO", aiState: null, lastActivityAt: old }, now), null);
  assert.equal(classifyOpenItem({ status: "DONE", aiState: "ai:can-nguoi", lastActivityAt: old }, now), null);
});

test("doneWindowStart: thứ 2 tính từ thứ 6, ngày khác tính từ hôm qua (00:00 giờ VN)", () => {
  // Thứ 2 2026-11-02 → thứ 6 2026-10-30 00:00 VN = 2026-10-29T17:00Z
  assert.equal(doneWindowStart(d("2026-11-02")).toISOString(), "2026-10-29T17:00:00.000Z");
  // Thứ 5 2026-11-05 → thứ 4 2026-11-04 00:00 VN
  assert.equal(doneWindowStart(d("2026-11-05")).toISOString(), "2026-11-03T17:00:00.000Z");
  // Chủ nhật 2026-11-08 → thứ 6 2026-11-06
  assert.equal(doneWindowStart(d("2026-11-08")).toISOString(), "2026-11-05T17:00:00.000Z");
});

test("summarizeWorkload: theo người, người trống việc, việc chưa giao", () => {
  const items = [
    { status: "IN_PROGRESS", points: 3, assignee: person("an") },
    { status: "TODO", points: 2, assignee: person("an") },
    { status: "TODO", points: 1, assignee: person("binh") },
    { status: "TODO", points: 0, assignee: null },
  ];
  const overdue = new Map([["binh", 2]]);
  const load = summarizeWorkload(items, [person("an"), person("binh"), person("chi")], overdue);
  assert.deepEqual(load.people, [
    { name: "AN", username: "an", open: 2, inProgress: 1, todo: 1, points: 5, overdue: 0 },
    { name: "BINH", username: "binh", open: 1, inProgress: 0, todo: 1, points: 1, overdue: 2 },
  ]);
  assert.deepEqual(load.idle, [person("chi")]);
  assert.equal(load.unassigned, 1);
});

test("summarizeWorkload: người chỉ có việc quá hạn ngoài sprint vẫn được liệt kê, không tính là trống việc", () => {
  const load = summarizeWorkload([], [person("dung")], new Map([["dung", 1]]));
  assert.deepEqual(load.people, [{ name: "DUNG", username: "dung", open: 0, inProgress: 0, todo: 0, points: 0, overdue: 1 }]);
  assert.deepEqual(load.idle, []);
});
