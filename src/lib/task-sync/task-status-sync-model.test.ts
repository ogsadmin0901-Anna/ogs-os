import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createReloadBatcher,
  parseTaskStatusEvent,
  shouldReloadOn,
  taskEventMatches,
  taskEventVisible,
  taskSyncWatch,
  type BatcherTimers,
  type TaskStatusEvent,
} from "./task-status-sync-model";

// OGS-314 — lọc sự kiện "việc đổi trạng thái" + gom tải lại.

const ev = (patch: Partial<TaskStatusEvent> = {}): TaskStatusEvent => ({
  type: "work_item_status",
  kind: "item",
  id: "w1",
  workItemId: "w1",
  spaceId: "s1",
  status: "DONE",
  ...patch,
});

test("parseTaskStatusEvent: payload trigger đúng dạng → sự kiện; sai dạng → null", () => {
  assert.deepEqual(parseTaskStatusEvent({ type: "work_item_status", kind: "subtask", id: "t1", workItemId: "w1", spaceId: "s1", status: "DONE" }), {
    type: "work_item_status",
    kind: "subtask",
    id: "t1",
    workItemId: "w1",
    spaceId: "s1",
    status: "DONE",
  });
  // Việc không thuộc space → spaceId null.
  assert.equal(parseTaskStatusEvent({ type: "work_item_status", kind: "item", id: "w1", workItemId: "w1", spaceId: null, status: "TODO" })?.spaceId, null);
  assert.equal(parseTaskStatusEvent(null), null);
  assert.equal(parseTaskStatusEvent({ type: "new_message" }), null);
  assert.equal(parseTaskStatusEvent({ ...ev(), kind: "epic" }), null);
  assert.equal(parseTaskStatusEvent({ ...ev(), status: "REOPENED" }), null);
  assert.equal(parseTaskStatusEvent({ ...ev(), id: "" }), null);
  assert.equal(parseTaskStatusEvent({ ...ev(), workItemId: "x".repeat(41) }), null);
  assert.equal(parseTaskStatusEvent({ ...ev(), spaceId: 12 }), null);
});

test("taskEventVisible: space bị chặn với người xem → không phát; còn lại phát", () => {
  assert.equal(taskEventVisible({ spaceId: "s1" }, []), true);
  assert.equal(taskEventVisible({ spaceId: "s1" }, ["s2"]), true);
  assert.equal(taskEventVisible({ spaceId: "s1" }, ["s1"]), false);
  assert.equal(taskEventVisible({ spaceId: null }, ["s1"]), true);
});

test("taskEventMatches: chỉ màn đang hiện việc đó (việc, việc con, việc cha của việc con, space theo dõi)", () => {
  const watch = taskSyncWatch(["w1", "t9", null, ""], []);
  assert.equal(taskEventMatches(ev(), watch), true);
  assert.equal(taskEventMatches(ev({ id: "w2", workItemId: "w2" }), watch), false);
  // Việc con đang hiện.
  assert.equal(taskEventMatches(ev({ kind: "subtask", id: "t9", workItemId: "w5" }), watch), true);
  // Việc con của việc đang hiện (chi tiết việc / tiến độ checklist).
  assert.equal(taskEventMatches(ev({ kind: "subtask", id: "t1", workItemId: "w1" }), watch), true);
  // Theo dõi cả space.
  const bySpace = taskSyncWatch([], ["s1"]);
  assert.equal(taskEventMatches(ev({ id: "w7", workItemId: "w7" }), bySpace), true);
  assert.equal(taskEventMatches(ev({ id: "w7", workItemId: "w7", spaceId: "s2" }), bySpace), false);
  assert.equal(taskEventMatches(ev({ id: "w7", workItemId: "w7", spaceId: null }), bySpace), false);
});

test("shouldReloadOn: việc đang hiện đổi / luồng nối lại sau khi đứt → tải lại; lần nối đầu, sự kiện khác → không", () => {
  const watch = taskSyncWatch(["w1"]);
  assert.equal(shouldReloadOn(ev(), watch), true);
  assert.equal(shouldReloadOn(ev({ id: "w2", workItemId: "w2" }), watch), false);
  assert.equal(shouldReloadOn({ type: "resync" }, watch), true);
  assert.equal(shouldReloadOn({ type: "resync", initial: true }, watch), false);
  assert.equal(shouldReloadOn({ type: "new_message" }, watch), false);
  assert.equal(shouldReloadOn({ type: "notification_count" }, watch), false);
});

/** Đồng hồ giả: chạy hẹn giờ theo tay. */
function fakeTimers() {
  let now = 0;
  let seq = 0;
  const jobs = new Map<number, { at: number; fn: () => void }>();
  const timers: BatcherTimers = {
    set: (fn, ms) => {
      const id = ++seq;
      jobs.set(id, { at: now + ms, fn });
      return id;
    },
    clear: (handle) => {
      jobs.delete(handle as number);
    },
  };
  const advance = (ms: number) => {
    now += ms;
    for (const [id, job] of [...jobs]) {
      if (job.at <= now) {
        jobs.delete(id);
        job.fn();
      }
    }
  };
  return { timers, advance, size: () => jobs.size };
}

test("createReloadBatcher: nhiều lần xin trong 1 giây → tải 1 lần (hàm mới nhất), ở cuối khoảng", () => {
  const clock = fakeTimers();
  const batcher = createReloadBatcher(1000, clock.timers);
  const calls: string[] = [];
  batcher.request(() => calls.push("a"));
  clock.advance(300);
  batcher.request(() => calls.push("b"));
  batcher.request(() => calls.push("c"));
  assert.equal(batcher.pending(), true);
  clock.advance(699);
  assert.equal(calls.length, 0);
  clock.advance(1);
  assert.deepEqual(calls, ["c"]);
  assert.equal(batcher.pending(), false);
  // Khoảng gom mới.
  batcher.request(() => calls.push("d"));
  clock.advance(1000);
  assert.deepEqual(calls, ["c", "d"]);
});

test("createReloadBatcher: cancel → không tải", () => {
  const clock = fakeTimers();
  const batcher = createReloadBatcher(1000, clock.timers);
  let calls = 0;
  batcher.request(() => calls++);
  batcher.cancel();
  clock.advance(2000);
  assert.equal(calls, 0);
  assert.equal(clock.size(), 0);
  assert.equal(batcher.pending(), false);
});
