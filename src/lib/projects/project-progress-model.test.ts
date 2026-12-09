import { test } from "node:test";
import assert from "node:assert/strict";
import { buildProgress, filterProgressByPic, NO_PIC, taskDueIso, type ProgressTask } from "./project-progress-model";

const now = new Date("2026-12-09T02:00:00Z"); // 09:00 VN thứ 4, 09/12
const A = { id: "a", name: "An" };
const B = { id: "b", name: "Bình" };

const t = (id: string, due: string | null, over: Partial<ProgressTask> = {}): ProgressTask => ({
  id, spaceId: "s", code: id.toUpperCase(), title: `Việc ${id}`, status: "TODO", assignee: A, due, epicTitle: "Mốc 1", blockedReason: null, ...over,
});

test("taskDueIso: hạn ngày giờ; chỉ có ngày → 23:59 VN", () => {
  assert.equal(taskDueIso({ deadline: null, deadlineAt: new Date("2026-12-09T16:30:00Z") }), "2026-12-09T16:30:00.000Z");
  assert.equal(taskDueIso({ deadline: new Date("2026-12-09T00:00:00Z"), deadlineAt: null }), "2026-12-09T16:59:00.000Z");
  assert.equal(taskDueIso({ deadline: null, deadlineAt: null }), null);
});

test("buildProgress: Quá hạn / Hôm nay / Tuần này theo giờ VN, bỏ việc đã đóng, sắp theo hạn", () => {
  const p = buildProgress(
    [
      t("late", "2026-12-08T10:00:00Z"),
      t("today2330", "2026-12-09T16:30:00Z"), // AC7: 23:30 VN hôm nay
      t("todayEarly", "2026-12-09T05:00:00Z"),
      t("fri", "2026-12-11T05:00:00Z"),
      t("nextweek", "2026-12-15T05:00:00Z"),
      t("nodue", null),
      t("done", "2026-12-08T10:00:00Z", { status: "DONE" }),
      t("cancel", "2026-12-09T10:00:00Z", { status: "CANCELLED" }),
    ],
    [],
    now,
  );
  assert.deepEqual(p.groups.overdue.map((x) => x.id), ["late"]);
  assert.deepEqual(p.groups.today.map((x) => x.id), ["todayEarly", "today2330"]);
  assert.deepEqual(p.groups.week.map((x) => x.id), ["fri"]);
});

test("buildProgress: AC8 — Bị chặn kèm lý do; mốc chưa có PIC (bỏ mốc đã đóng)", () => {
  const p = buildProgress(
    [t("blk", null, { status: "BLOCKED", blockedReason: "Chờ khách gửi logo" }), t("ok", null)],
    [
      { id: "m1", spaceId: "s", code: "M1", title: "Mốc 1", deliveryDate: "2026-12-20", status: "TODO", assigneeId: null },
      { id: "m2", spaceId: "s", code: "M2", title: "Mốc 2", deliveryDate: "2026-12-15", status: "IN_PROGRESS", assigneeId: "a" },
      { id: "m3", spaceId: "s", code: "M3", title: "Mốc 3", deliveryDate: null, status: "DONE", assigneeId: null },
      { id: "m4", spaceId: "s", code: "M4", title: "Mốc 4", deliveryDate: "2026-12-12", status: "TODO", assigneeId: null },
    ],
    now,
  );
  assert.deepEqual(p.blocked.map((x) => [x.id, x.blockedReason]), [["blk", "Chờ khách gửi logo"]]);
  assert.deepEqual(p.unownedMilestones.map((m) => m.id), ["m4", "m1"]);
});

test("filterProgressByPic: lọc nhóm + Bị chặn theo PIC; Chưa giao; mốc không lọc", () => {
  const p = buildProgress(
    [
      t("a1", "2026-12-09T10:00:00Z"),
      t("b1", "2026-12-09T10:00:00Z", { assignee: B }),
      t("n1", "2026-12-09T10:00:00Z", { assignee: null }),
      t("b2", null, { assignee: B, status: "BLOCKED", blockedReason: "x" }),
    ],
    [{ id: "m1", spaceId: "s", code: "M1", title: "M", deliveryDate: null, status: "TODO", assigneeId: null }],
    now,
  );
  assert.deepEqual(p.pics.map((x) => x.id), ["a", "b"]);
  assert.equal(p.hasUnassigned, true);
  assert.deepEqual(filterProgressByPic(p, "b").groups.today.map((x) => x.id), ["b1"]);
  assert.deepEqual(filterProgressByPic(p, "b").blocked.map((x) => x.id), ["b2"]);
  assert.deepEqual(filterProgressByPic(p, "a").blocked, []);
  assert.deepEqual(filterProgressByPic(p, NO_PIC).groups.today.map((x) => x.id), ["n1"]);
  assert.equal(filterProgressByPic(p, "b").unownedMilestones.length, 1);
  assert.equal(filterProgressByPic(p, ""), p);
});
