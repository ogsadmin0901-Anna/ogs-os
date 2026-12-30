import { test } from "node:test";
import assert from "node:assert/strict";
import type { Priority, WorkItemStatus } from "@prisma/client";
import type { Ymd } from "@/lib/calendar-time";
import { planRange } from "@/lib/my-work-plan-model";
import { groupClientWork } from "@/lib/crm/clients-work-model";
import {
  DEFAULT_FIN_WORK_FILTER,
  DEFAULT_FIN_WORK_PREFS,
  FIN_NONE_VALUE,
  buildFinWeeklyProgress,
  buildFinWorkCounts,
  cleanFinWorkAnchor,
  finInitials,
  finWeekRange,
  finWorkBucket,
  finWorkOptions,
  isFinWorkFiltered,
  parseFinWorkPrefs,
  serializeFinWorkPrefs,
  viewFinWork,
  type FinWorkFilterable,
} from "./fin-work-model";

// OGS-396 — tab Công việc của Tài chính (FIN Studio V4): 4 thẻ, Weekly progress, lọc, nhóm PIC.

const TODAY = "2026-12-30" as Ymd; // Thứ 4
const NOW = new Date("2026-12-30T03:00:00.000Z"); // 10:00 giờ VN

let seq = 0;
function row(p: Partial<FinWorkFilterable> & { status?: WorkItemStatus } = {}): FinWorkFilterable & { id: string; kind: "item" } {
  seq += 1;
  return {
    id: `w${seq}`,
    kind: "item",
    title: p.title ?? `Việc ${seq}`,
    key: p.key ?? `FIN-${seq}`,
    status: p.status ?? "TODO",
    priority: (p.priority ?? "MEDIUM") as Priority,
    deadline: p.deadline === undefined ? TODAY : p.deadline,
    deadlineTime: p.deadlineTime ?? null,
    startDate: p.startDate ?? null,
    closedAt: p.closedAt ?? null,
    waiting: p.waiting ?? null,
    brand: p.brand ?? null,
    assignee: p.assignee === undefined ? { id: "u1", name: "Thu Trang" } : p.assignee,
  };
}

test("AC (mục 7): ngăn thẻ — Hoàn thành / Đang làm (gồm Chờ duyệt) / Cần làm (gồm Đang chờ)", () => {
  assert.equal(finWorkBucket("DONE"), "done");
  assert.equal(finWorkBucket("IN_PROGRESS"), "doing");
  assert.equal(finWorkBucket("IN_REVIEW"), "doing");
  assert.equal(finWorkBucket("TODO"), "todo");
  assert.equal(finWorkBucket("BLOCKED"), "todo");
});

test("4 thẻ: chỉ việc có ngày trong kỳ; Quá hạn = chưa đóng và quá hạn; bỏ việc Đã hủy và việc chưa có ngày", () => {
  const range = planRange("week", TODAY);
  const rows = [
    row({ status: "TODO" }),
    row({ status: "IN_PROGRESS", deadline: "2026-12-28" as Ymd }), // quá hạn
    row({ status: "IN_REVIEW" }),
    row({ status: "DONE", deadline: "2026-12-28" as Ymd }), // xong → không quá hạn
    row({ status: "CANCELLED" }),
    row({ status: "TODO", deadline: null }), // chưa có ngày
    row({ status: "TODO", deadline: "2027-01-10" as Ymd }), // ngoài kỳ
  ];
  assert.deepEqual(buildFinWorkCounts(rows, range, TODAY, NOW), { total: 4, todo: 1, doing: 2, done: 1, overdue: 1 });
});

test("AC2: Weekly progress = Hoàn thành / tổng việc có ngày trong tuần chứa ngày mốc; không theo bộ lọc, không tính việc chưa có ngày", () => {
  assert.deepEqual(finWeekRange(TODAY), { start: "2026-12-28", end: "2027-01-03" });
  const rows = [
    row({ status: "DONE", deadline: "2026-12-28" as Ymd }),
    row({ status: "DONE", deadline: "2027-01-03" as Ymd }),
    row({ status: "TODO", deadline: "2026-12-31" as Ymd }),
    row({ status: "TODO", deadline: null }), // chưa có ngày → không tính
    row({ status: "DONE", deadline: "2027-01-04" as Ymd }), // tuần sau
    row({ status: "CANCELLED", deadline: "2026-12-29" as Ymd }),
  ];
  const w = buildFinWeeklyProgress(rows, TODAY, TODAY);
  assert.deepEqual(w, { start: "2026-12-28", end: "2027-01-03", done: 2, total: 3, percent: 66 });
  // Bộ lọc Trạng thái chỉ đổi dòng của bảng, không đổi số tiến độ (hàm không nhận bộ lọc).
  const range = planRange("week", TODAY);
  const onlyDone = viewFinWork(rows, { ...DEFAULT_FIN_WORK_FILTER, status: "DONE" }, range, TODAY, NOW);
  assert.equal(onlyDone.dated.length, 2);
  assert.deepEqual(buildFinWeeklyProgress(rows, TODAY, TODAY), w);
  assert.equal(buildFinWeeklyProgress([], TODAY, TODAY).percent, 0);
});

test("Lọc ở trình duyệt: thẻ, Trạng thái, Brand (kể cả Chưa có nhãn), Ưu tiên, PIC (kể cả Chưa giao), ô tìm", () => {
  const range = planRange("week", TODAY);
  const a = row({ title: "Đối soát ngân hàng", brand: { id: "b1", name: "Collagen" }, priority: "HIGH" });
  const b = row({ title: "Nộp thuế", status: "IN_PROGRESS", assignee: null, deadline: "2026-12-28" as Ymd });
  const c = row({ title: "Báo cáo P&L", status: "DONE", assignee: { id: "u2", name: "An" } });
  const all = [a, b, c];
  const ids = (f: Partial<typeof DEFAULT_FIN_WORK_FILTER>) =>
    viewFinWork(all, { ...DEFAULT_FIN_WORK_FILTER, ...f }, range, TODAY, NOW).dated.map((d) => d.entry.id);
  assert.deepEqual(ids({}), [a.id, b.id, c.id]);
  assert.deepEqual(ids({ card: "overdue" }), [b.id]);
  assert.deepEqual(ids({ card: "done" }), [c.id]);
  assert.deepEqual(ids({ status: "IN_PROGRESS" }), [b.id]);
  assert.deepEqual(ids({ brand: "b1" }), [a.id]);
  assert.deepEqual(ids({ brand: FIN_NONE_VALUE }), [b.id, c.id]);
  assert.deepEqual(ids({ priority: "HIGH" }), [a.id]);
  assert.deepEqual(ids({ pic: FIN_NONE_VALUE }), [b.id]);
  assert.deepEqual(ids({ pic: "u2" }), [c.id]);
  assert.deepEqual(ids({ search: "doi soat" }), [a.id]);
  assert.equal(isFinWorkFiltered(DEFAULT_FIN_WORK_FILTER), false);
  assert.equal(isFinWorkFiltered({ ...DEFAULT_FIN_WORK_FILTER, pic: "u2" }), true);
});

test("AC1: nhóm theo PIC (tên A–Z, Chưa giao cuối), hoàn thành / tổng mỗi nhóm; việc chưa có ngày không vào nhóm", () => {
  const range = planRange("week", TODAY);
  const rows = [
    row({ assignee: { id: "u2", name: "Thu Trang" }, status: "DONE" }),
    row({ assignee: { id: "u2", name: "Thu Trang" } }),
    row({ assignee: null }),
    row({ assignee: { id: "u3", name: "An" } }),
    row({ assignee: { id: "u3", name: "An" }, deadline: null }),
  ];
  const view = viewFinWork(rows, DEFAULT_FIN_WORK_FILTER, range, TODAY, NOW);
  assert.equal(view.noDate.length, 1);
  const groups = groupClientWork(
    { dated: view.dated.map((d) => ({ ...d, entry: { ...d.entry, space: null, workItemId: d.entry.id } as never })), noDate: [] },
    "pic",
    NOW,
  );
  assert.deepEqual(
    groups.map((g) => [g.name, g.done, g.total]),
    [
      ["An", 0, 1],
      ["Thu Trang", 1, 2],
      [null, 0, 1],
    ],
  );
});

test("Lựa chọn ô Brand / PIC, chữ tắt avatar, cookie kỳ, ngày mốc", () => {
  const opts = finWorkOptions([
    row({ brand: { id: "b2", name: "Zeta" }, assignee: { id: "u1", name: "Bình" } }),
    row({ brand: { id: "b1", name: "Alpha" }, assignee: null }),
    row({ brand: null }),
  ]);
  assert.deepEqual(opts.brands, [
    { id: "b1", name: "Alpha" },
    { id: "b2", name: "Zeta" },
  ]);
  assert.equal(opts.noBrand, true);
  assert.equal(opts.noPic, true);
  assert.equal(finInitials("Nguyễn Thu Trang"), "TT");
  assert.equal(finInitials("An"), "AN");
  assert.equal(finInitials(""), "?");
  assert.deepEqual(parseFinWorkPrefs(null), DEFAULT_FIN_WORK_PREFS);
  assert.deepEqual(parseFinWorkPrefs(serializeFinWorkPrefs({ view: "month" })), { view: "month" });
  assert.deepEqual(parseFinWorkPrefs('{"view":"year"}'), DEFAULT_FIN_WORK_PREFS);
  assert.deepEqual(parseFinWorkPrefs("{lỗi"), DEFAULT_FIN_WORK_PREFS);
  assert.equal(cleanFinWorkAnchor("2026-12-01", TODAY), "2026-12-01");
  assert.equal(cleanFinWorkAnchor("hôm qua", TODAY), TODAY);
});
