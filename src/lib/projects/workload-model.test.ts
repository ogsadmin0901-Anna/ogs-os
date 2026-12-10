import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildWorkload,
  CAPACITY_INVALID,
  formatHours,
  freeHours,
  inWorkloadWeek,
  isWorkloadTypeName,
  normalizeWeekStart,
  parseCapacityInput,
  shiftWeek,
  UNASSIGNED_LABEL,
  validateCapacity,
  workloadDueIso,
  type WorkloadOptions,
  type WorkloadTask,
} from "./workload-model";

const now = new Date("2026-12-09T02:00:00Z"); // 09:00 VN thứ 4, 09/12 — tuần 07/12 → 13/12
const WEEK = "2026-12-07";
const A = { id: "a", name: "An" };
const B = { id: "b", name: "Bình" };

const t = (id: string, over: Partial<WorkloadTask> = {}): WorkloadTask => ({
  id, spaceId: "s", code: id.toUpperCase(), title: `Việc ${id}`, status: "TODO", typeName: "Task", assignee: A, estimate: 4,
  due: "2026-12-10T16:59:00.000Z", projectName: "Dự án X", ...over,
});

const opts = (over: Partial<WorkloadOptions> = {}): WorkloadOptions => ({
  weekStart: WEEK, now, teamUserIds: null, capacities: new Map(), ...over,
});

test("AC1: 3 việc mở (2 việc 4h, 1 việc trống) → Việc mở 3, Giờ dự kiến 8, Thiếu estimate 1", () => {
  const r = buildWorkload([t("1"), t("2"), t("3", { estimate: null })], opts());
  assert.equal(r.rows.length, 1);
  assert.deepEqual(
    { open: r.rows[0].open, hours: r.rows[0].hours, missing: r.rows[0].missing },
    { open: 3, hours: 8, missing: 1 },
  );
});

test("estimate = 0 tính là thiếu, không cộng giờ", () => {
  const r = buildWorkload([t("1", { estimate: 0 }), t("2", { estimate: 2.5 })], opts());
  assert.equal(r.rows[0].missing, 1);
  assert.equal(r.rows[0].hours, 2.5);
});

test("AC2: việc Hủy / Xong không làm đổi số", () => {
  const base = [t("1"), t("2"), t("3", { estimate: null })];
  const withClosed = [...base, t("4", { status: "CANCELLED" }), t("5", { status: "DONE", estimate: null })];
  assert.deepEqual(buildWorkload(withClosed, opts()).rows, buildWorkload(base, opts()).rows);
});

test("AC3: năng lực 40h → Còn trống 32; chưa nhập → null (—); âm vẫn hiện số âm", () => {
  const tasks = [t("1"), t("2"), t("3", { estimate: null })];
  assert.equal(buildWorkload(tasks, opts({ capacities: new Map([["a", 40]]) })).rows[0].free, 32);
  const none = buildWorkload(tasks, opts()).rows[0];
  assert.equal(none.capacity, null);
  assert.equal(none.free, null);
  assert.equal(buildWorkload(tasks, opts({ capacities: new Map([["a", 5]]) })).rows[0].free, -3);
  assert.equal(freeHours(0, 0), 0);
});

test("AC4: hạn hôm qua → Quá hạn 1; hạn tuần sau → không tính ở tuần này", () => {
  const r = buildWorkload([t("1", { due: "2026-12-08T16:59:00.000Z" }), t("2", { due: "2026-12-15T16:59:00.000Z" })], opts());
  assert.equal(r.rows[0].open, 1);
  assert.equal(r.rows[0].overdue, 1);
});

test("lọc tuần: trong tuần / quá hạn trước tuần / không hạn được tính; hạn sau tuần bị bỏ (biên T2 00:00, CN 23:59 VN)", () => {
  const from = new Date("2026-12-06T17:00:00Z"); // T2 07/12 00:00 VN
  const to = new Date("2026-12-13T17:00:00Z"); // T2 14/12 00:00 VN
  assert.equal(inWorkloadWeek(null, WEEK, now), true);
  assert.equal(inWorkloadWeek(from, WEEK, now), true);
  assert.equal(inWorkloadWeek(new Date(to.getTime() - 60_000), WEEK, now), true); // CN 23:59
  assert.equal(inWorkloadWeek(to, WEEK, now), false);
  assert.equal(inWorkloadWeek(new Date("2026-11-30T05:00:00Z"), WEEK, now), true); // quá hạn từ tuần trước
  // Tuần sau: việc hạn ngày mai (trong tuần này, chưa quá hạn) không mang sang; việc đã quá hạn thì có.
  const next = shiftWeek(WEEK, 1);
  assert.equal(inWorkloadWeek(new Date("2026-12-10T16:59:00Z"), next, now), false);
  assert.equal(inWorkloadWeek(new Date("2026-12-08T16:59:00Z"), next, now), true);
  // Tuần trước: việc có hạn tuần này không tính.
  assert.equal(inWorkloadWeek(new Date("2026-12-10T16:59:00Z"), shiftWeek(WEEK, -1), now), false);
});

test("chỉ tính Story / Task / Bug — bỏ Epic, Subtask, Deal, không loại", () => {
  for (const name of ["Story", "task", "Bug", "Bug UI"]) assert.equal(isWorkloadTypeName(name), true, name);
  for (const name of ["Epic", "Subtask", "Deal", "", null]) assert.equal(isWorkloadTypeName(name), false, String(name));
  const r = buildWorkload([t("1", { typeName: "Epic" }), t("2", { typeName: "Subtask" }), t("3", { typeName: "Story" })], opts());
  assert.equal(r.rows[0].open, 1);
});

test("việc chưa giao → dòng Chưa giao riêng, không năng lực; lọc team thì ẩn dòng này và chỉ giữ PIC trong team", () => {
  const tasks = [t("1"), t("2", { assignee: B }), t("3", { assignee: null, estimate: null })];
  const all = buildWorkload(tasks, opts({ capacities: new Map([["a", 40], ["b", 20]]) }));
  assert.deepEqual(all.rows.map((r) => r.name), ["An", "Bình"]);
  assert.deepEqual(
    all.unassigned,
    { personId: null, name: UNASSIGNED_LABEL, open: 1, hours: 0, missing: 1, overdue: 0, capacity: null, free: null },
  );
  const team = buildWorkload(tasks, opts({ teamUserIds: new Set(["b"]) }));
  assert.deepEqual(team.rows.map((r) => r.name), ["Bình"]);
  assert.equal(team.unassigned, null);
  assert.equal(team.missing.length, 0);
});

test("AC5: bảng phụ = đúng việc thiếu ước tính, kèm Dự án và PIC (Chưa giao ở cuối)", () => {
  const r = buildWorkload(
    [
      t("1"),
      t("2", { estimate: null, title: "Viết bài" }),
      t("3", { assignee: B, estimate: 0, projectName: null, title: "Sửa lỗi" }),
      t("4", { assignee: null, estimate: null, title: "Chưa ai nhận" }),
      t("5", { estimate: null, status: "DONE" }),
    ],
    opts(),
  );
  assert.deepEqual(
    r.missing.map((m) => [m.title, m.projectName, m.assigneeName]),
    [["Viết bài", "Dự án X", "An"], ["Sửa lỗi", null, "Bình"], ["Chưa ai nhận", "Dự án X", UNASSIGNED_LABEL]],
  );
});

test("workloadDueIso: hạn ngày giờ; chỉ có ngày → 23:59 VN", () => {
  assert.equal(workloadDueIso({ deadline: null, deadlineAt: new Date("2026-12-09T16:30:00Z") }), "2026-12-09T16:30:00.000Z");
  assert.equal(workloadDueIso({ deadline: new Date("2026-12-09T00:00:00Z"), deadlineAt: null }), "2026-12-09T16:59:00.000Z");
  assert.equal(workloadDueIso({ deadline: null, deadlineAt: null }), null);
});

test("normalizeWeekStart: mặc định tuần hiện tại giờ VN; ngày bất kỳ → T2 của tuần đó; giá trị lạ → tuần hiện tại", () => {
  assert.equal(normalizeWeekStart(undefined, now), WEEK);
  assert.equal(normalizeWeekStart("2026-12-13", now), WEEK); // CN thuộc tuần T2 07/12
  assert.equal(normalizeWeekStart("abc", now), WEEK);
  // 23:30 CN 13/12 giờ UTC = 06:30 T2 14/12 giờ VN → tuần mới.
  assert.equal(normalizeWeekStart(undefined, new Date("2026-12-13T23:30:00Z")), "2026-12-14");
});

test("năng lực: 0–168, bước 0,5; trống = xoá; ngoài khoảng / lẻ / chữ → lỗi", () => {
  assert.deepEqual(parseCapacityInput("40"), { ok: true, value: 40 });
  assert.deepEqual(parseCapacityInput("37,5"), { ok: true, value: 37.5 });
  assert.deepEqual(parseCapacityInput(" 0 "), { ok: true, value: 0 });
  assert.deepEqual(parseCapacityInput("168"), { ok: true, value: 168 });
  assert.deepEqual(parseCapacityInput(""), { ok: true, value: null });
  for (const bad of ["169", "-1", "7.3", "abc", "1e2"]) assert.deepEqual(parseCapacityInput(bad), { ok: false, error: CAPACITY_INVALID }, bad);
  assert.deepEqual(validateCapacity(null), { ok: true, value: null });
  assert.equal(validateCapacity(Number.NaN).ok, false);
  assert.equal(validateCapacity(168.5).ok, false);
});

test("formatHours: dấu phẩy thập phân, dấu trừ", () => {
  assert.equal(formatHours(8), "8");
  assert.equal(formatHours(7.5), "7,5");
  assert.equal(formatHours(-3), "−3");
  assert.equal(formatHours(0.1 + 0.2), "0,3");
  assert.equal(formatHours(7.5, "en"), "7.5");
  assert.equal(formatHours(-2.25, "en"), "−2.25");
});
