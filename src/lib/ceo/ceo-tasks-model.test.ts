import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CEO_TASKS_INTERNAL,
  ceoTasksHref,
  completionMark,
  dueInstant,
  formatDueVn,
  isLate,
  isOnTime,
  matchesCustomer,
  monthBounds,
  monthInstantRange,
  openInTasksHref,
  parseCeoTasksQuery,
  periodInstantRange,
  pctOf,
  performanceByPerson,
  shiftMonth,
  splitPeriodSet,
  summarizeAgentCards,
  summarizeCards,
  tableSlice,
  taskCustomerId,
  type AgentTaskFact,
  type CeoTaskFact,
} from "./ceo-tasks-model";
import { CEO_TABS_UNDER_CONSTRUCTION, ceoTabHref, parseCeoTab } from "./goal-business-model";
import { resolveCeoTab } from "./ceo-overview-model";

// OGS-191 — tab Tasks Performance của Tổng quan CEO.

const at = (iso: string) => new Date(iso);
/** Hạn chỉ có ngày (cột @db.Date đọc ra UTC-midnight). */
const day = (ymd: string) => dueInstant({ deadline: new Date(`${ymd}T00:00:00.000Z`) });

const fact = (over: Partial<CeoTaskFact> & { id: string }): CeoTaskFact => ({
  status: "TODO",
  assigneeId: "u1",
  due: day("2026-12-15"),
  customerId: null,
  mark: null,
  ...over,
});

test("bộ lọc URL: mặc định tháng hiện tại (giờ VN) + Khách = Tất cả; giá trị lạ → mặc định", () => {
  assert.deepEqual(parseCeoTasksQuery({}, "2026-12-22"), { month: "2026-12", customer: "" });
  assert.deepEqual(parseCeoTasksQuery({ month: "2026-11", customer: "internal" }, "2026-12-22"), { month: "2026-11", customer: "internal" });
  assert.deepEqual(parseCeoTasksQuery({ month: "2026-13", customer: "x y" }, "2026-12-22"), { month: "2026-12", customer: "" });
  assert.deepEqual(parseCeoTasksQuery({ month: ["2026-10"], customer: "cus123" }, "2026-12-22"), { month: "2026-10", customer: "cus123" });
  assert.equal(ceoTasksHref({ month: "2026-12", customer: "" }, "2026-12-22"), "/ceo?tab=tasks");
  assert.equal(ceoTasksHref({ month: "2026-11", customer: "internal" }, "2026-12-22"), "/ceo?tab=tasks&month=2026-11&customer=internal");
});

test("tháng: ngày đầu / cuối, lùi / tiến qua năm, khoảng giờ VN", () => {
  assert.deepEqual(monthBounds("2026-02"), { from: "2026-02-01", to: "2026-02-28" });
  assert.deepEqual(monthBounds("2026-12"), { from: "2026-12-01", to: "2026-12-31" });
  assert.equal(shiftMonth("2026-01", -1), "2025-12");
  assert.equal(shiftMonth("2026-12", 1), "2027-01");
  const r = monthInstantRange("2026-12");
  assert.equal(r.start.toISOString(), "2026-11-30T17:00:00.000Z");
  assert.equal(r.end.toISOString(), "2026-12-31T17:00:00.000Z");
});

test("hạn chỉ có ngày tính tới hết 23:59:59 giờ VN; hạn có giờ giữ nguyên", () => {
  assert.equal(day("2026-12-15")?.toISOString(), "2026-12-15T16:59:59.999Z");
  assert.equal(dueInstant({ deadline: new Date("2026-12-15T00:00:00Z"), deadlineAt: at("2026-12-15T03:00:00Z") })?.toISOString(), "2026-12-15T03:00:00.000Z");
  assert.equal(dueInstant({ deadline: null, deadlineAt: null }), null);
  assert.equal(formatDueVn(day("2026-12-15") as Date, false), "15/12/2026");
  assert.equal(formatDueVn(at("2026-12-15T10:30:00Z"), true), "15/12/2026 17:30");
});

test("khách của việc: trực tiếp, không có thì khách gắn sớm nhất; Nội bộ = không gắn khách", () => {
  assert.equal(taskCustomerId({ customerId: "c1", linkedCustomerIds: ["c2"] }), "c1");
  assert.equal(taskCustomerId({ customerId: null, linkedCustomerIds: ["c2", "c3"] }), "c2");
  assert.equal(taskCustomerId({ customerId: null, linkedCustomerIds: [] }), null);
  assert.equal(matchesCustomer("c1", ""), true);
  assert.equal(matchesCustomer(null, CEO_TASKS_INTERNAL), true);
  assert.equal(matchesCustomer("c1", CEO_TASKS_INTERNAL), false);
  assert.equal(matchesCustomer("c1", "c1"), true);
  assert.equal(matchesCustomer(null, "c1"), false);
});

test("AC1: 4 thẻ khớp tập việc có hạn trong kỳ; đổi Tháng / Khách thì số đổi; Nội bộ chỉ đếm việc không gắn khách", () => {
  const agents = new Set(["bot"]);
  const rows: CeoTaskFact[] = [
    fact({ id: "a", due: day("2026-12-01"), customerId: "c1", status: "DONE", mark: at("2026-11-30T05:00:00Z") }),
    fact({ id: "b", due: day("2026-12-31"), customerId: null }),
    fact({ id: "c", due: day("2026-11-30"), customerId: null }), // tháng trước
    fact({ id: "d", due: null }), // không có hạn
    fact({ id: "e", due: day("2026-12-10"), status: "CANCELLED" }), // Huỷ
    fact({ id: "f", due: day("2026-12-10"), assigneeId: "bot" }), // việc Agent
    fact({ id: "g", due: day("2026-12-20"), customerId: "c2", assigneeId: null }), // chưa có người làm — vẫn tính vào thẻ
  ];
  const dec = splitPeriodSet(rows, { month: "2026-12", customer: "" }, agents);
  assert.deepEqual(dec.people.map((r) => r.id), ["a", "b", "g"]);
  assert.deepEqual(dec.agent.map((r) => r.id), ["f"]);
  assert.equal(summarizeCards(dec.people, at("2026-12-22T00:00:00Z")).total, 3);

  const nov = splitPeriodSet(rows, { month: "2026-11", customer: "" }, agents);
  assert.deepEqual(nov.people.map((r) => r.id), ["c"]);

  const internal = splitPeriodSet(rows, { month: "2026-12", customer: CEO_TASKS_INTERNAL }, agents);
  assert.deepEqual(internal.people.map((r) => r.id), ["b"]);
  const c1 = splitPeriodSet(rows, { month: "2026-12", customer: "c1" }, agents);
  assert.deepEqual(c1.people.map((r) => r.id), ["a"]);
});

test("hạn có giờ lúc 00:30 ngày 1 giờ VN (17:30 UTC hôm trước) thuộc tháng của giờ VN", () => {
  const r = fact({ id: "x", due: at("2026-11-30T17:30:00Z") });
  assert.equal(splitPeriodSet([r], { month: "2026-12", customer: "" }, new Set()).people.length, 1);
  assert.equal(splitPeriodSet([r], { month: "2026-11", customer: "" }, new Set()).people.length, 0);
});

test("OGS-240: lọc Năm — ?year=YYYY là cả năm (tháng hợp lệ thắng năm); link giữ ?year=; mặc định vẫn là tháng hiện tại", () => {
  assert.deepEqual(parseCeoTasksQuery({ year: "2027" }, "2026-12-22"), { month: "2027", customer: "" });
  assert.deepEqual(parseCeoTasksQuery({ year: "2027", month: "2027-03" }, "2026-12-22"), { month: "2027-03", customer: "" });
  // OGS-286: link cũ trỏ kỳ trước 2026 → kỳ đầu tiên hợp lệ.
  assert.deepEqual(parseCeoTasksQuery({ year: "2025" }, "2026-12-22"), { month: "2026", customer: "" });
  assert.deepEqual(parseCeoTasksQuery({ year: "2025", month: "2025-03" }, "2026-12-22"), { month: "2026-01", customer: "" });
  assert.deepEqual(parseCeoTasksQuery({ year: "abc" }, "2026-12-22"), { month: "2026-12", customer: "" });
  assert.deepEqual(parseCeoTasksQuery({ year: "1999" }, "2026-12-22"), { month: "2026-12", customer: "" });
  assert.equal(ceoTasksHref({ month: "2026", customer: "" }, "2026-12-22"), "/ceo?tab=tasks&year=2026");
  assert.equal(ceoTasksHref({ month: "2025", customer: "internal" }, "2026-12-22"), "/ceo?tab=tasks&year=2025&customer=internal");
  const r = periodInstantRange("2026");
  assert.equal(r.start.toISOString(), "2025-12-31T17:00:00.000Z");
  assert.equal(r.end.toISOString(), "2026-12-31T17:00:00.000Z");
  assert.deepEqual(periodInstantRange("2026-12"), monthInstantRange("2026-12"));
});

test("OGS-240: cả năm = việc có hạn trong mọi tháng của năm (giờ VN); năm khác không vào", () => {
  const rows: CeoTaskFact[] = [
    fact({ id: "jan", due: day("2026-01-01") }),
    fact({ id: "jun", due: day("2026-06-15") }),
    fact({ id: "dec", due: day("2026-12-31") }),
    fact({ id: "vnNewYear", due: at("2026-12-31T17:30:00Z") }), // 00:30 ngày 01/01/2027 giờ VN → năm 2027
    fact({ id: "prev", due: day("2025-12-31") }),
    fact({ id: "cancel", due: day("2026-05-05"), status: "CANCELLED" }),
  ];
  const y2026 = splitPeriodSet(rows, { month: "2026", customer: "" }, new Set());
  assert.deepEqual(y2026.people.map((r) => r.id), ["jan", "jun", "dec"]);
  const y2027 = splitPeriodSet(rows, { month: "2027", customer: "" }, new Set());
  assert.deepEqual(y2027.people.map((r) => r.id), ["vnNewYear"]);
  const jun = splitPeriodSet(rows, { month: "2026-06", customer: "" }, new Set());
  assert.deepEqual(jun.people.map((r) => r.id), ["jun"], "chọn lại 1 tháng → đúng như trước");
});

test("AC2: 3 việc xong (1 xong trễ) + 1 việc quá hạn chưa xong → Đã hoàn thành = 3, Trễ hạn = 2", () => {
  const now = at("2026-12-22T05:00:00Z");
  const due = day("2026-12-15");
  const people = [
    fact({ id: "1", status: "DONE", due, mark: at("2026-12-10T05:00:00Z") }),
    fact({ id: "2", status: "DONE", due, mark: at("2026-12-15T16:59:00Z") }),
    fact({ id: "3", status: "DONE", due, mark: at("2026-12-16T02:00:00Z") }), // xong trễ
    fact({ id: "4", status: "IN_PROGRESS", due }), // quá hạn chưa xong
  ];
  const [p] = performanceByPerson(people, new Map([["u1", "An"]]), now);
  assert.deepEqual(p, { userId: "u1", name: "An", total: 4, completed: 3, late: 2 });
  const cards = summarizeCards(people, now);
  assert.deepEqual(cards, { total: 4, completed: 3, completedPct: 75, late: 2, latePct: 50, onTime: 2, onTimePct: 67 });
});

test("AC2b: việc cần duyệt nộp trước hạn, duyệt sau hạn → mốc = lúc nộp, không tính trễ", () => {
  const due = day("2026-12-15") as Date;
  const changes = [
    { from: "TODO", to: "IN_PROGRESS", at: at("2026-12-01T02:00:00Z") },
    { from: "IN_PROGRESS", to: "IN_REVIEW", at: at("2026-12-14T02:00:00Z") },
    { from: "IN_REVIEW", to: "DONE", at: at("2026-12-18T02:00:00Z") },
  ];
  const mark = completionMark("DONE", changes, null);
  assert.equal(mark?.toISOString(), "2026-12-14T02:00:00.000Z");
  const f = fact({ id: "r", status: "DONE", due, mark });
  assert.equal(isLate(f, at("2026-12-22T00:00:00Z")), false);
  assert.equal(isOnTime(f), true);

  // Đang chờ duyệt, đã nộp đúng hạn → không trễ dù hiện tại đã quá hạn.
  const waiting = completionMark("IN_REVIEW", changes.slice(0, 2), null);
  assert.equal(isLate(fact({ id: "w", status: "IN_REVIEW", due, mark: waiting }), at("2026-12-22T00:00:00Z")), false);
});

test("mốc hoàn thành: bị trả sửa rồi nộp lại → lần nộp được duyệt; không qua duyệt → lúc chuyển Hoàn thành; trạng thái khác → null", () => {
  const changes = [
    { from: "IN_PROGRESS", to: "IN_REVIEW", at: at("2026-12-10T00:00:00Z") },
    { from: "IN_REVIEW", to: "IN_PROGRESS", at: at("2026-12-11T00:00:00Z") },
    { from: "IN_PROGRESS", to: "IN_REVIEW", at: at("2026-12-17T00:00:00Z") },
    { from: "IN_REVIEW", to: "DONE", at: at("2026-12-19T00:00:00Z") },
  ];
  assert.equal(completionMark("DONE", changes, null)?.toISOString(), "2026-12-17T00:00:00.000Z");
  const direct = [{ from: "IN_PROGRESS", to: "DONE", at: at("2026-12-12T00:00:00Z") }];
  assert.equal(completionMark("DONE", direct, null)?.toISOString(), "2026-12-12T00:00:00.000Z");
  assert.equal(completionMark("IN_PROGRESS", changes, null), null);
  // Dữ liệu cũ không có lịch sử → giờ cập nhật cuối.
  assert.equal(completionMark("DONE", [], at("2026-12-05T00:00:00Z"))?.toISOString(), "2026-12-05T00:00:00.000Z");
  // Hoàn thành rồi mở lại rồi Hoàn thành thẳng → lần Hoàn thành cuối.
  const reopened = [...changes, { from: "DONE", to: "IN_PROGRESS", at: at("2026-12-20T00:00:00Z") }, { from: "IN_PROGRESS", to: "DONE", at: at("2026-12-21T00:00:00Z") }];
  assert.equal(completionMark("DONE", reopened, null)?.toISOString(), "2026-12-21T00:00:00.000Z");
});

test("AC6: mẫu số = 0 → null (hiện Chưa có), không phải 0%", () => {
  assert.equal(pctOf(0, 0), null);
  assert.equal(pctOf(0, 4), 0);
  const empty = summarizeCards([], at("2026-12-22T00:00:00Z"));
  assert.deepEqual(empty, { total: 0, completed: 0, completedPct: null, late: 0, latePct: null, onTime: 0, onTimePct: null });
  const noneDone = summarizeCards([fact({ id: "x", due: day("2026-12-30") })], at("2026-12-22T00:00:00Z"));
  assert.equal(noneDone.onTimePct, null);
  assert.equal(noneDone.completedPct, 0);
});

test("theo người: bỏ việc chưa có người làm, xếp Tổng giảm dần, tài khoản không còn tên vẫn hiện", () => {
  const now = at("2026-12-01T00:00:00Z");
  const people = [
    fact({ id: "1", assigneeId: "u2" }),
    fact({ id: "2", assigneeId: "u1" }),
    fact({ id: "3", assigneeId: "u2" }),
    fact({ id: "4", assigneeId: null }),
  ];
  const out = performanceByPerson(people, new Map([["u1", "Bình"]]), now);
  assert.deepEqual(out.map((p) => [p.userId, p.total, p.name]), [["u2", 2, "?"], ["u1", 1, "Bình"]]);
});

test("bảng: xếp Hạn tăng dần, tối đa 50 dòng, kèm tổng", () => {
  const rows = Array.from({ length: 60 }, (_, i) => fact({ id: `t${String(i).padStart(2, "0")}`, due: at(`2026-12-${String((i % 28) + 1).padStart(2, "0")}T00:00:00Z`) }));
  const s = tableSlice(rows);
  assert.equal(s.rows.length, 50);
  assert.equal(s.total, 60);
  for (let i = 1; i < s.rows.length; i++) assert.ok((s.rows[i - 1].due as Date) <= (s.rows[i].due as Date));
});

test("4 thẻ Agent: theo Khách, không theo Tháng; Đã phát hành tuần này = Hoàn thành trong tuần T2–CN giờ VN", () => {
  const now = at("2026-12-23T05:00:00Z"); // Thứ 4 23/12 giờ VN → tuần 21/12–27/12
  const a = (over: Partial<AgentTaskFact> & { id: string }): AgentTaskFact => ({
    status: "IN_PROGRESS",
    customerId: null,
    aiState: null,
    stage: null,
    doneAt: null,
    ...over,
  });
  const rows = [
    a({ id: "1", aiState: "ai:dang-code", stage: "doing" }),
    a({ id: "2", aiState: "ai:cho-review", stage: "checking" }),
    a({ id: "3", aiState: "ai:cho-test", stage: "checking", customerId: "c1" }),
    a({ id: "4", aiState: "ai:cho-duyet-code", stage: "approval" }),
    a({ id: "5", status: "DONE", doneAt: at("2026-12-20T17:00:00Z") }), // 00:00 T2 21/12 giờ VN → trong tuần
    a({ id: "6", status: "DONE", doneAt: at("2026-12-20T16:59:00Z") }), // CN tuần trước
    a({ id: "7", aiState: "ai:dang-phan-tich", stage: "spec" }),
  ];
  assert.deepEqual(summarizeAgentCards(rows, "", now), { doing: 1, checking: 2, codeReview: 1, releasedThisWeek: 1 });
  assert.deepEqual(summarizeAgentCards(rows, "c1", now), { doing: 0, checking: 1, codeReview: 0, releasedThisWeek: 0 });
  assert.deepEqual(summarizeAgentCards(rows, CEO_TASKS_INTERNAL, now), { doing: 1, checking: 1, codeReview: 1, releasedThisWeek: 1 });
});

test("AC4: 3 nút Mở trong Công việc mở /calendar?view=tasks với đúng phạm vi + nhóm", () => {
  const parse = (href: string) => {
    const u = new URL(href, "https://x");
    return { path: u.pathname, view: u.searchParams.get("view"), scope: u.searchParams.get("scope"), kind: u.searchParams.get("kind") };
  };
  assert.deepEqual(parse(openInTasksHref("mine")), { path: "/calendar", view: "tasks", scope: "mine", kind: "people" });
  assert.deepEqual(parse(openInTasksHref("team")), { path: "/calendar", view: "tasks", scope: "company", kind: "people" });
  assert.deepEqual(parse(openInTasksHref("agent")), { path: "/calendar", view: "tasks", scope: "company", kind: "agent" });
});

test("AC7: ?tab=tasks mở đúng tab (khung 7 tab OGS-337, không phải Đang làm); goals (mặc định); ops / link cũ chỉ có tháng → cash", () => {
  assert.equal(parseCeoTab("tasks"), "tasks");
  assert.equal(resolveCeoTab({ tab: "tasks", month: "2026-12", customer: "internal" }), "tasks");
  assert.equal(CEO_TABS_UNDER_CONSTRUCTION.has("tasks"), false);
  assert.equal(ceoTabHref("tasks"), "/ceo?tab=tasks");
  assert.equal(parseCeoTab("goals"), "goals");
  assert.equal(parseCeoTab(undefined), "goals");
  assert.equal(parseCeoTab("abc"), "goals");
  assert.equal(resolveCeoTab({ tab: "ops" }), "cash");
  assert.equal(resolveCeoTab({ month: "2026-12" }), "cash");
  assert.equal(ceoTabHref("goals"), "/ceo");
  assert.equal(ceoTabHref("cash"), "/ceo?tab=cash");
});
