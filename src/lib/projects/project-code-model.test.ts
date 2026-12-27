import { test } from "node:test";
import assert from "node:assert/strict";
import {
  EMPTY_TALLY,
  addTally,
  formatProjectCode,
  isTaskOverdue,
  nextMilestone,
  nextTask,
  progressTotal,
  projectNextAction,
  projectCodeNumber,
  tallyStatus,
  taskProgressPct,
} from "./project-code-model";

test("mã PRJ: đệm 3 chữ số, vượt 999 thì dài thêm", () => {
  assert.equal(formatProjectCode(1), "PRJ001");
  assert.equal(formatProjectCode(42), "PRJ042");
  assert.equal(formatProjectCode(999), "PRJ999");
  assert.equal(formatProjectCode(1000), "PRJ1000");
  assert.equal(projectCodeNumber("PRJ007"), 7);
  assert.equal(projectCodeNumber("PRJ1000"), 1000);
  assert.equal(projectCodeNumber("DEAL007"), null);
  assert.equal(projectCodeNumber(null), null);
});

test("tiến độ theo task = Xong / (tổng − Hủy)", () => {
  let t = EMPTY_TALLY;
  t = tallyStatus(t, "DONE", 3);
  t = tallyStatus(t, "TODO", 2);
  t = tallyStatus(t, "BLOCKED");
  t = tallyStatus(t, "CANCELLED", 4);
  assert.deepEqual(t, { open: 3, done: 3, overdue: 0, cancelled: 4 });
  assert.equal(progressTotal(t), 6);
  assert.equal(taskProgressPct(t), 50);
  // AC7: chỉ có việc Hủy → chưa có tiến độ.
  assert.equal(taskProgressPct(tallyStatus(EMPTY_TALLY, "CANCELLED", 2)), null);
  assert.deepEqual(addTally(t, { open: 1, done: 0, overdue: 1, cancelled: 0 }), { open: 4, done: 3, overdue: 1, cancelled: 4 });
});

test("quá hạn: chưa đóng + hạn đã qua (ô ngày tính hết ngày GMT+7); Hủy không quá hạn", () => {
  const now = new Date("2026-12-09T05:00:00Z"); // 12:00 GMT+7 ngày 09/12
  const day = (ymd: string) => new Date(`${ymd}T00:00:00Z`);
  assert.equal(isTaskOverdue({ status: "TODO", deadline: day("2026-12-08"), deadlineAt: null }, now), true);
  assert.equal(isTaskOverdue({ status: "TODO", deadline: day("2026-12-09"), deadlineAt: null }, now), false);
  assert.equal(isTaskOverdue({ status: "IN_PROGRESS", deadline: null, deadlineAt: new Date("2026-12-09T04:00:00Z") }, now), true);
  assert.equal(isTaskOverdue({ status: "CANCELLED", deadline: day("2026-12-01"), deadlineAt: null }, now), false);
  assert.equal(isTaskOverdue({ status: "DONE", deadline: day("2026-12-01"), deadlineAt: null }, now), false);
  assert.equal(isTaskOverdue({ status: "BLOCKED", deadline: null, deadlineAt: null }, now), false);
});

test("mốc tiếp theo: Epic chưa đóng có mốc bàn giao sớm nhất", () => {
  const epics = [
    { id: "a", title: "A", status: "DONE", deliveryDate: "2026-12-01" },
    { id: "b", title: "B", status: "IN_PROGRESS", deliveryDate: "2026-12-20" },
    { id: "c", title: "C", status: "TODO", deliveryDate: "2026-12-15" },
    { id: "d", title: "D", status: "CANCELLED", deliveryDate: "2026-12-02" },
    { id: "e", title: "E", status: "TODO", deliveryDate: null },
  ];
  assert.equal(nextMilestone(epics)?.id, "c");
  assert.equal(nextMilestone(epics.filter((e) => e.id !== "c" && e.id !== "b")), null);
});

test("nextTask (OGS-274): việc chưa đóng có hạn sớm nhất, việc trễ đứng trước, bỏ việc đã đóng / không hạn", () => {
  const t = (id: string, status: string, deadline: string | null, deadlineAt: string | null = null) => ({
    id,
    title: `Việc ${id}`,
    status,
    deadline: deadline ? new Date(`${deadline}T00:00:00Z`) : null,
    deadlineAt: deadlineAt ? new Date(deadlineAt) : null,
  });
  const list = [t("a", "TODO", "2026-12-30"), t("b", "IN_PROGRESS", "2026-12-20"), t("c", "DONE", "2026-12-01"), t("d", "TODO", null)];
  assert.equal(nextTask(list)?.task.id, "b");
  // Hạn ngày giờ sớm hơn hết ngày của ô Hạn (ngày) cùng ngày.
  assert.equal(nextTask([t("x", "TODO", "2026-12-20"), t("y", "TODO", null, "2026-12-20T03:00:00Z")])?.task.id, "y");
  assert.equal(nextTask([t("c", "CANCELLED", "2026-12-01"), t("d", "TODO", null)]), null);
});

test("projectNextAction: việc trước, không có thì mốc bàn giao, không có cả hai → null; trễ theo GMT+7", () => {
  const now = new Date("2026-12-26T05:00:00Z");
  const task = { task: { id: "t1", title: "Gửi báo giá" }, due: new Date("2026-12-24T16:59:59.999Z") };
  assert.deepEqual(projectNextAction(task, null, now), { kind: "task", id: "t1", title: "Gửi báo giá", dueDate: "2026-12-24", overdue: true });
  const ms = { epicId: "e1", title: "Bàn giao", date: "2026-12-26" };
  assert.deepEqual(projectNextAction(null, ms, now), { kind: "milestone", id: "e1", title: "Bàn giao", dueDate: "2026-12-26", overdue: false });
  assert.equal(projectNextAction(null, { ...ms, date: "2026-12-25" }, now)?.overdue, true);
  assert.equal(projectNextAction(task, ms, now)?.kind, "task");
  assert.equal(projectNextAction(null, null, now), null);
});
