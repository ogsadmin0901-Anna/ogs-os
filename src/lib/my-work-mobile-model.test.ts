import { test } from "node:test";
import assert from "node:assert/strict";
import type { MyWorkItemEntry } from "@/lib/my-work-types";
import {
  DEFAULT_MOBILE_FILTERS,
  buildMobileList,
  compareMobileEntries,
  dueBucket,
  knownProjectFilter,
  matchesMobileChip,
  matchesMobileStatus,
  mobileChipOrDefault,
  mobileProjectOptions,
  visibleMobileChips,
  type MobileFilters,
} from "./my-work-mobile-model";

const vn = (local: string) => new Date(`${local}+07:00`);
const NOW = vn("2026-12-26T10:00:00");
const TODAY = "2026-12-26";
const NO_FACETS = { priorities: [], workspace: null };

let seq = 0;
function entry(over: Partial<MyWorkItemEntry> = {}): MyWorkItemEntry {
  seq += 1;
  return {
    kind: "item",
    id: `w${seq}`,
    key: `OGS-${seq}`,
    title: `Việc ${seq}`,
    status: "TODO",
    priority: "MEDIUM",
    type: null,
    space: { id: "s1", key: "OGS", name: "OGS" },
    sprint: null,
    epic: null,
    project: null,
    customer: null,
    assignee: null,
    workspace: "client",
    closedAt: null,
    deadline: null,
    deadlineTime: null,
    deadlineFromParent: false,
    checklist: { done: 0, total: 0 },
    estimate: null,
    spentMinutes: 0,
    upcomingMinutes: 0,
    remainingMinutes: null,
    overrunMinutes: 0,
    nextBlock: null,
    workItemId: `w${seq}`,
    ...over,
  };
}

const build = (entries: MyWorkItemEntry[], opts: { chip?: Parameters<typeof buildMobileList>[1]["chip"]; filters?: Partial<MobileFilters>; search?: string; priorities?: ("P0" | "P1" | "P2")[] } = {}) =>
  buildMobileList(entries, {
    chip: opts.chip ?? "all",
    filters: { ...DEFAULT_MOBILE_FILTERS, ...opts.filters },
    facets: { ...NO_FACETS, priorities: opts.priorities ?? [] },
    search: opts.search,
    now: NOW,
  });

test("visibleMobileChips: đúng thứ tự, Chờ tôi duyệt / AI theo quyền", () => {
  assert.deepEqual(visibleMobileChips({ canApprove: false, hasAi: false }), ["today", "overdue", "all", "focus"]);
  assert.deepEqual(visibleMobileChips({ canApprove: true, hasAi: true }), ["today", "overdue", "approvals", "all", "focus", "ai"]);
  assert.equal(mobileChipOrDefault("ai", ["today", "overdue", "all"]), "all");
  assert.equal(mobileChipOrDefault("today", ["today", "overdue", "all"]), "today");
});

test("matchesMobileStatus: mặc định ẩn Xong / Huỷ / Lưu trữ; việc lưu trữ chỉ ở Đã lưu trữ", () => {
  const todo = entry();
  const done = entry({ status: "DONE" });
  const cancelled = entry({ status: "CANCELLED" });
  const archived = entry({ archived: true });
  assert.deepEqual([todo, done, cancelled, archived].map((e) => matchesMobileStatus(e, "open")), [true, false, false, false]);
  assert.deepEqual([todo, done, cancelled, archived].map((e) => matchesMobileStatus(e, "done")), [false, true, false, false]);
  assert.deepEqual([todo, done, cancelled, archived].map((e) => matchesMobileStatus(e, "cancelled")), [false, false, true, false]);
  assert.deepEqual([todo, done, cancelled, archived].map((e) => matchesMobileStatus(e, "archived")), [false, false, false, true]);
});

test("chip: Hôm nay = hạn hôm nay · Trễ hạn = hạn trước hôm nay, chưa xong", () => {
  assert.equal(matchesMobileChip(entry({ deadline: TODAY }), "today", TODAY), true);
  assert.equal(matchesMobileChip(entry({ deadline: "2026-12-25" }), "today", TODAY), false);
  assert.equal(matchesMobileChip(entry({ deadline: "2026-12-25" }), "overdue", TODAY), true);
  assert.equal(matchesMobileChip(entry({ deadline: "2026-12-25", status: "DONE" }), "overdue", TODAY), false);
  assert.equal(matchesMobileChip(entry({ deadline: null }), "overdue", TODAY), false);
  assert.equal(matchesMobileChip(entry(), "approvals", TODAY), false);
});

test("AC5: Tất cả hiện đủ trễ → hôm nay → hạn sau 10 ngày → không hạn (kể cả hạn xa hơn 7 ngày)", () => {
  const none = entry({ title: "Không hạn" });
  const far = entry({ title: "Hạn xa", deadline: "2027-01-05" });
  const today = entry({ title: "Hôm nay", deadline: TODAY });
  const late = entry({ title: "Trễ", deadline: "2026-12-20" });
  const { entries, counts } = build([none, far, today, late]);
  assert.deepEqual(entries.map((e) => e.title), ["Trễ", "Hôm nay", "Hạn xa", "Không hạn"]);
  assert.deepEqual(counts, { today: 1, overdue: 1, all: 4 });
});

test("thứ tự: sắp tới hạn gần trước · cùng ngày có giờ trước, giờ sớm trước, rồi ưu tiên cao trước", () => {
  const a = entry({ title: "A", deadline: "2026-12-28" });
  const b = entry({ title: "B", deadline: "2026-12-27" });
  const c = entry({ title: "C", deadline: TODAY, deadlineTime: "15:00" });
  const d = entry({ title: "D", deadline: TODAY, deadlineTime: "09:00" });
  const e = entry({ title: "E", deadline: TODAY, priority: "CRITICAL" });
  const f = entry({ title: "F", deadline: TODAY, priority: "LOW" });
  const sorted = [a, b, c, d, e, f].sort((x, y) => compareMobileEntries(x, y, TODAY));
  assert.deepEqual(sorted.map((x) => x.title), ["D", "C", "E", "F", "B", "A"]);
  assert.equal(dueBucket(entry({ deadline: "2026-12-01" }), TODAY), 0);
  assert.equal(dueBucket(entry(), TODAY), 3);
});

test("AC3: lọc dự án / ưu tiên đổi danh sách + số trên chip", () => {
  const p1 = { id: "p1", name: "Dự án 1" };
  const list = [
    entry({ project: p1, deadline: TODAY, priority: "CRITICAL" }),
    entry({ project: p1, deadline: "2026-12-20" }),
    entry({ deadline: TODAY }),
    entry(),
  ];
  assert.deepEqual(build(list).counts, { today: 2, overdue: 1, all: 4 });
  assert.deepEqual(build(list, { filters: { project: "p1" } }).counts, { today: 1, overdue: 1, all: 2 });
  assert.deepEqual(build(list, { priorities: ["P0"] }).counts, { today: 1, overdue: 0, all: 1 });
  assert.equal(build(list, { chip: "today", filters: { project: "p1" } }).entries.length, 1);
});

test("AC4: chọn trạng thái Hoàn thành thì thấy việc Xong; chip Trễ hạn không có việc đã xong", () => {
  const list = [entry({ title: "Mở" }), entry({ title: "Xong", status: "DONE", deadline: "2026-12-20" })];
  assert.deepEqual(build(list).entries.map((e) => e.title), ["Mở"]);
  const done = build(list, { filters: { status: "done" } });
  assert.deepEqual(done.entries.map((e) => e.title), ["Xong"]);
  assert.deepEqual(done.counts, { today: 0, overdue: 0, all: 1 });
});

test("ô tìm lọc cả danh sách và số; chip Chờ tôi duyệt / AI → danh sách rỗng", () => {
  const list = [entry({ title: "Gọi khách Đà Nẵng" }), entry({ title: "Viết báo cáo" })];
  assert.equal(build(list, { search: "da nang" }).counts.all, 1);
  assert.equal(build(list, { chip: "approvals" }).entries.length, 0);
  assert.equal(build(list, { chip: "ai" }).counts.all, 2);
});

test("mobileProjectOptions / knownProjectFilter", () => {
  const list = [entry({ project: { id: "b", name: "Bê" } }), entry({ project: { id: "a", name: "An" } }), entry({ project: { id: "b", name: "Bê" } }), entry()];
  const options = mobileProjectOptions(list);
  assert.deepEqual(options, [{ id: "a", name: "An" }, { id: "b", name: "Bê" }]);
  assert.equal(knownProjectFilter("a", options), "a");
  assert.equal(knownProjectFilter("x", options), null);
  assert.equal(knownProjectFilter(null, options), null);
});

test("OGS-311 AC2: chip Hôm nay gồm việc đang chờ tới ngày follow-up; lọc Chờ người khác chỉ còn việc đang chờ", () => {
  const waiting = (followUpDate: string | null) => ({ userId: null, name: "PMAX", what: null, followUpDate });
  const followUp = entry({ deadline: "2027-01-20", waiting: waiting(TODAY) });
  const later = entry({ deadline: "2027-01-20", waiting: waiting("2026-12-30") });
  const plain = entry({ deadline: TODAY });
  assert.equal(matchesMobileChip(followUp, "today", TODAY), true);
  assert.equal(matchesMobileChip(later, "today", TODAY), false);
  const list = build([followUp, later, plain], { chip: "today" });
  assert.deepEqual(list.entries.map((e) => e.id).sort(), [followUp.id, plain.id].sort());
  assert.equal(list.counts.today, 2);
  const onlyWaiting = buildMobileList([followUp, later, plain], {
    chip: "all",
    filters: DEFAULT_MOBILE_FILTERS,
    facets: { ...NO_FACETS, waiting: true },
    now: NOW,
  });
  assert.deepEqual(onlyWaiting.entries.map((e) => e.id).sort(), [followUp.id, later.id].sort());
});
