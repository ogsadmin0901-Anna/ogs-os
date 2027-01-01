import { test } from "node:test";
import assert from "node:assert/strict";
import type { Priority, WorkItemStatus } from "@prisma/client";
import type { Ymd } from "@/lib/calendar-time";
import { planRange } from "@/lib/my-work-plan-model";
import {
  DEFAULT_PEOPLE_WORK_FILTER,
  DEFAULT_PEOPLE_WORK_PREFS,
  PEOPLE_BACKLOG_KEY,
  PEOPLE_WORK_AREA,
  buildPeopleWorkCounts,
  canEditPeopleWork,
  cleanPeopleWorkAnchor,
  groupPeopleWork,
  isPeopleWorkArea,
  isPeopleWorkFiltered,
  isPeopleWorkOverdue,
  parsePeopleWorkPrefs,
  peopleWorkAreaWhere,
  peopleWorkMarkedDays,
  peopleWorkProgress,
  serializePeopleWorkPrefs,
  viewPeopleWork,
  withStatusOverrides,
  type PeopleWorkFilterable,
} from "./people-work-model";

// OGS-418 — tab Công việc của People: lọc khối, Backlog, quá hạn, tiến độ theo kỳ, quyền.

const TODAY = "2026-12-30" as Ymd; // Thứ 4
const NOW = new Date("2026-12-30T03:00:00.000Z"); // 10:00 giờ VN

let seq = 0;
function row(p: Partial<PeopleWorkFilterable> & { status?: WorkItemStatus } = {}): PeopleWorkFilterable & { id: string } {
  seq += 1;
  return {
    id: `w${seq}`,
    title: p.title ?? `Việc ${seq}`,
    key: p.key ?? `PEP-${seq}`,
    status: p.status ?? "TODO",
    priority: (p.priority ?? "MEDIUM") as Priority,
    deadline: p.deadline === undefined ? TODAY : p.deadline,
    deadlineTime: p.deadlineTime ?? null,
    startDate: p.startDate ?? null,
    closedAt: p.closedAt ?? null,
    waiting: p.waiting ?? null,
    brand: null,
    customer: null,
    assignee: p.assignee === undefined ? { id: "u1", name: "Thu Trang" } : p.assignee,
  };
}

test("AC2: chỉ khối Nhân sự — điều kiện khối là area PEOPLE, việc Tài chính / khối khác không thuộc tab", () => {
  assert.equal(PEOPLE_WORK_AREA, "PEOPLE");
  assert.deepEqual(peopleWorkAreaWhere(), { area: "PEOPLE" });
  assert.equal(isPeopleWorkArea("PEOPLE"), true);
  for (const other of ["FINANCE", "CLIENTS", "INTERNAL", "GENERAL", null, undefined]) assert.equal(isPeopleWorkArea(other), false, String(other));
});

test("AC5: quyền — bot (SYSTEM) chỉ xem, không có vai cũng không sửa; người thường qua (quyền từng việc do luồng sửa việc kiểm)", () => {
  assert.equal(canEditPeopleWork("SYSTEM"), false);
  assert.equal(canEditPeopleWork(null), false);
  assert.equal(canEditPeopleWork(undefined), false);
  assert.equal(canEditPeopleWork("ADMIN"), true);
  assert.equal(canEditPeopleWork("USER"), true);
});

test("AC4: thẻ số + tiến độ theo kỳ đang chọn — không tính việc chưa có ngày, việc Đã hủy, việc ngoài kỳ", () => {
  const range = planRange("week", TODAY);
  const rows = [
    row({ status: "DONE" }),
    row({ status: "IN_PROGRESS" }),
    row({ status: "TODO", deadline: "2026-12-28" as Ymd }), // quá hạn, trong tuần
    row({ status: "TODO", deadline: null }), // backlog
    row({ status: "CANCELLED" }),
    row({ status: "TODO", deadline: "2027-01-20" as Ymd }), // ngoài kỳ
  ];
  const counts = buildPeopleWorkCounts(rows, range, TODAY, NOW);
  assert.deepEqual(counts, { total: 3, todo: 1, doing: 1, done: 1, overdue: 1 });
  assert.deepEqual(peopleWorkProgress(counts), { done: 1, total: 3, percent: 33 });
  assert.deepEqual(peopleWorkProgress({ done: 0, total: 0 }), { done: 0, total: 0, percent: 0 });
  // Kỳ Ngày: chỉ việc hạn hôm nay.
  const day = buildPeopleWorkCounts(rows, planRange("day", TODAY), TODAY, NOW);
  assert.equal(day.total, 2);
  assert.deepEqual(peopleWorkProgress(day), { done: 1, total: 2, percent: 50 });
});

test("AC4: quá hạn — chưa đóng và qua hạn; việc đã Xong / chưa có hạn không quá hạn", () => {
  assert.equal(isPeopleWorkOverdue({ status: "TODO", deadline: "2026-12-29" as Ymd }, NOW), true);
  assert.equal(isPeopleWorkOverdue({ status: "DONE", deadline: "2026-12-29" as Ymd }, NOW), false);
  assert.equal(isPeopleWorkOverdue({ status: "TODO", deadline: null }, NOW), false);
  assert.equal(isPeopleWorkOverdue({ status: "TODO", deadline: TODAY }, NOW), false);
  assert.equal(isPeopleWorkOverdue({ status: "TODO", deadline: TODAY, deadlineTime: "09:00" }, NOW), true);
});

test("AC4: việc chưa có ngày → nhóm Backlog ở CUỐI, sau mọi nhóm PIC; nhóm PIC đếm hoàn thành / tổng", () => {
  const range = planRange("week", TODAY);
  const an = { id: "u2", name: "An" };
  const rows = [
    row({ assignee: an, status: "DONE" }),
    row({ assignee: an }),
    row({ assignee: null }),
    row({ deadline: null, title: "Chưa có ngày 1" }),
    row({ deadline: null, assignee: an, title: "Chưa có ngày 2", status: "DONE", closedAt: NOW.toISOString() }),
  ];
  const view = viewPeopleWork(rows, DEFAULT_PEOPLE_WORK_FILTER, range, TODAY, NOW);
  assert.equal(view.dated.length, 3);
  assert.equal(view.backlog.length, 2);
  const groups = groupPeopleWork(view, TODAY, NOW);
  assert.deepEqual(
    groups.pic.map((g) => [g.name, g.done, g.total]),
    [
      ["An", 1, 2],
      [null, 0, 1],
    ],
  );
  assert.equal(groups.backlog?.key, PEOPLE_BACKLOG_KEY);
  assert.deepEqual([groups.backlog?.done, groups.backlog?.total], [1, 2]);
  // Backlog không lọt vào nhóm PIC.
  assert.ok(groups.pic.every((g) => g.rows.every((r) => r.deadline !== null)));
  // Không có việc chưa có ngày → không có nhóm Backlog.
  assert.equal(groupPeopleWork(viewPeopleWork([row()], DEFAULT_PEOPLE_WORK_FILTER, range, TODAY, NOW), TODAY, NOW).backlog, null);
});

test("bộ lọc Trạng thái / Ưu tiên / thẻ / ô tìm chỉ lọc dòng (cả Backlog); thẻ Quá hạn ẩn Backlog", () => {
  const range = planRange("week", TODAY);
  const rows = [
    row({ priority: "HIGH", title: "Tuyển dụng" }),
    row({ priority: "LOW", status: "DONE" }),
    row({ deadline: "2026-12-28" as Ymd }),
    row({ deadline: null, priority: "HIGH" }),
  ];
  const f = DEFAULT_PEOPLE_WORK_FILTER;
  const byPriority = viewPeopleWork(rows, { ...f, priority: "HIGH" }, range, TODAY, NOW);
  assert.deepEqual([byPriority.dated.length, byPriority.backlog.length], [1, 1]);
  const byStatus = viewPeopleWork(rows, { ...f, status: "DONE" }, range, TODAY, NOW);
  assert.deepEqual([byStatus.dated.length, byStatus.backlog.length], [1, 0]);
  const overdue = viewPeopleWork(rows, { ...f, card: "overdue" }, range, TODAY, NOW);
  assert.deepEqual([overdue.dated.length, overdue.backlog.length], [1, 0]);
  const search = viewPeopleWork(rows, { ...f, search: "tuyen" }, range, TODAY, NOW);
  assert.equal(search.dated.length, 1);
  assert.equal(isPeopleWorkFiltered(f), false);
  assert.equal(isPeopleWorkFiltered({ ...f, priority: "LOW" }), true);
  assert.equal(isPeopleWorkFiltered({ ...f, search: "  " }), false);
});

test("lịch nhỏ: chấm ở ngày có việc; đè trạng thái tại chỗ giữ nguyên các trường khác", () => {
  const marked = peopleWorkMarkedDays([{ day: TODAY }, { day: TODAY }, { day: "2026-12-31" as Ymd }]);
  assert.deepEqual([...marked].sort(), ["2026-12-30", "2026-12-31"]);
  const a = row();
  const b = row();
  const out = withStatusOverrides([a, b], (e) => e.id, new Map([[a.id, "DONE" as WorkItemStatus]]));
  assert.equal(out[0].status, "DONE");
  assert.equal(out[0].deadline, a.deadline);
  assert.equal(out[0].key, a.key);
  assert.equal(out[1], b);
});

test("lựa chọn lưu: mặc định Tuần + Danh sách; đọc / ghi cookie; ngày mốc sai → hôm nay", () => {
  assert.deepEqual(parsePeopleWorkPrefs(null), DEFAULT_PEOPLE_WORK_PREFS);
  assert.deepEqual(parsePeopleWorkPrefs("rác"), DEFAULT_PEOPLE_WORK_PREFS);
  assert.deepEqual(parsePeopleWorkPrefs(serializePeopleWorkPrefs({ view: "month", mode: "kanban" })), { view: "month", mode: "kanban" });
  assert.deepEqual(parsePeopleWorkPrefs(JSON.stringify({ view: "year", mode: "grid" })), DEFAULT_PEOPLE_WORK_PREFS);
  assert.equal(cleanPeopleWorkAnchor("2027-01-05", TODAY), "2027-01-05");
  assert.equal(cleanPeopleWorkAnchor("hôm qua", TODAY), TODAY);
});
