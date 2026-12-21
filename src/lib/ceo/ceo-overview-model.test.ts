// node:test — chạy: npx tsx --test src/lib/ceo/ceo-overview-model.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CEO_NOT_AVAILABLE,
  CEO_PERIOD_ERROR,
  cardValueText,
  ceoCsv,
  ceoListHref,
  ceoOverviewHref,
  closedTaskStatuses,
  customerStatusHref,
  hasReviewStatus,
  isDealToClose,
  isOpenDealWithoutDue,
  NONE_STATUS,
  isOverdueTask,
  isProjectRunning,
  isReviewTask,
  monthPeriod,
  paginate,
  parseCeoQuery,
  selectCardIds,
  summarizeCustomers,
  topBreakdown,
  vnClock,
  type CeoFilters,
  type CrmSpaceFacts,
  type CustomerFacts,
  type ProfileStatusItem,
  type DealFacts,
  type ProjectFacts,
  type TaskFacts,
} from "@/lib/ceo/ceo-overview-model";

const TODAY = "2026-12-09";
const DEC: CeoFilters = { from: "2026-12-01", to: "2026-12-31", teamUserIds: null, customerId: null };

const deal = (p: Partial<DealFacts> = {}): DealFacts => ({
  id: "d1",
  status: "TODO",
  deadline: "2026-12-20",
  stageName: "Dealing contract",
  stagePhase: "QUALIFIED",
  ownerId: "u1",
  assigneeId: null,
  customerId: "c1",
  ...p,
});
const project = (p: Partial<ProjectFacts> = {}): ProjectFacts => ({
  id: "p1",
  status: "ON_TRACK",
  startDate: "2026-11-01",
  endDate: "2027-01-31",
  ownerId: "u1",
  customerIds: ["c1", "c2"],
  ...p,
});
const task = (p: Partial<TaskFacts> = {}): TaskFacts => ({
  id: "t1",
  status: "IN_PROGRESS",
  deadline: "2026-12-05",
  assigneeId: "u1",
  customerId: null,
  ...p,
});

test("kỳ mặc định = tháng hiện tại (giờ VN), kể cả tháng 12 và tháng 2", () => {
  assert.deepEqual(monthPeriod("2026-12-09"), { from: "2026-12-01", to: "2026-12-31" });
  assert.deepEqual(monthPeriod("2028-02-10"), { from: "2028-02-01", to: "2028-02-29" });
  const q = parseCeoQuery({}, TODAY);
  assert.equal(q.from, "2026-12-01");
  assert.equal(q.to, "2026-12-31");
  assert.equal(q.page, 1);
  assert.equal(q.error, null);
});

test("từ ngày > đến ngày → báo lỗi ở bộ lọc (không truy vấn)", () => {
  assert.equal(parseCeoQuery({ from: "2026-12-20", to: "2026-12-01" }, TODAY).error, CEO_PERIOD_ERROR);
  assert.notEqual(parseCeoQuery({ from: "2026-02-30", to: "2026-12-01" }, TODAY).error, null);
});

test("tham số URL: id lạ bị bỏ, trang < 1 → 1, thẻ lạ → null", () => {
  const q = parseCeoQuery({ team: "{not:1}", customer: "c_1", card: "abc", page: "-3" }, TODAY);
  assert.equal(q.team, "");
  assert.equal(q.customer, "c_1");
  assert.equal(q.card, null);
  assert.equal(q.page, 1);
  assert.equal(parseCeoQuery({ card: "overdue", page: "2" }, TODAY).card, "overdue");
});

test("URL giữ kỳ, bộ lọc, thẻ và trang (quay lại đúng chỗ)", () => {
  const q = { from: "2026-12-01", to: "2026-12-31", team: "t1", customer: "" };
  const href = ceoListHref(q, "overdue", 2);
  assert.equal(href, "/ceo/list?from=2026-12-01&to=2026-12-31&team=t1&card=overdue&page=2");
  const back = parseCeoQuery(Object.fromEntries(new URLSearchParams(href.split("?")[1])), TODAY);
  assert.deepEqual([back.from, back.to, back.team, back.card, back.page], ["2026-12-01", "2026-12-31", "t1", "overdue", 2]);
  assert.equal(ceoOverviewHref(q), "/ceo?tab=ops&from=2026-12-01&to=2026-12-31&team=t1");
});

test("Deal cần chốt: Open + Hạn ≤ cuối kỳ (gồm quá hạn); không Hạn / Won / Lost không đếm", () => {
  assert.equal(isDealToClose(deal(), DEC), true);
  assert.equal(isDealToClose(deal({ deadline: "2026-10-01" }), DEC), true, "quá hạn vẫn đếm");
  assert.equal(isDealToClose(deal({ deadline: "2027-01-01" }), DEC), false);
  assert.equal(isDealToClose(deal({ deadline: null }), DEC), false);
  // OGS-60: tên stage trong bảng ánh xạ (8 Pipeline Stage) quyết định Deal Status trước phase.
  assert.equal(isDealToClose(deal({ stageName: "Sign off", stagePhase: "WON" }), DEC), false);
  assert.equal(isDealToClose(deal({ stageName: "Cancel", stagePhase: "LOST" }), DEC), false);
  assert.equal(isDealToClose(deal({ stageName: "Active", stagePhase: null }), DEC), false, "Active = Won");
  assert.equal(isDealToClose(deal({ stageName: "Stage tự thêm", stagePhase: "WON" }), DEC), false);
  assert.equal(isDealToClose(deal({ stagePhase: "LEAD" }), DEC), true, "không lọc theo stage cụ thể");
});

test("Deal: lọc Team theo Deal Owner (trống → người được giao), lọc Khách theo customerId", () => {
  const team: CeoFilters = { ...DEC, teamUserIds: new Set(["u2"]) };
  assert.equal(isDealToClose(deal({ ownerId: "u1" }), team), false);
  assert.equal(isDealToClose(deal({ ownerId: null, assigneeId: "u2" }), team), true);
  assert.equal(isDealToClose(deal(), { ...DEC, customerId: "c2" }), false);
  assert.equal(isDealToClose(deal(), { ...DEC, customerId: "c1" }), true);
});

test("Dự án đang chạy: khác Xong / Tạm dừng / Hủy, thời gian giao với kỳ, thiếu ngày = không giới hạn", () => {
  assert.equal(isProjectRunning(project(), DEC), true);
  for (const status of ["DONE", "PAUSED", "CANCELLED"]) assert.equal(isProjectRunning(project({ status }), DEC), false);
  assert.equal(isProjectRunning(project({ status: "PENDING" }), DEC), true);
  assert.equal(isProjectRunning(project({ startDate: "2027-01-01" }), DEC), false);
  assert.equal(isProjectRunning(project({ endDate: "2026-11-30" }), DEC), false);
  assert.equal(isProjectRunning(project({ endDate: "2026-12-01" }), DEC), true, "giao đúng ngày đầu kỳ");
  assert.equal(isProjectRunning(project({ startDate: null, endDate: null }), DEC), true);
  assert.equal(isProjectRunning(project(), { ...DEC, teamUserIds: new Set(["u9"]) }), false);
});

test("Dự án: lọc Khách qua bảng nối Khách ↔ Dự án (dự án gắn nhiều khách vẫn đếm 1 lần)", () => {
  assert.equal(isProjectRunning(project(), { ...DEC, customerId: "c2" }), true);
  assert.equal(isProjectRunning(project(), { ...DEC, customerId: "c9" }), false);
  assert.equal(isProjectRunning(project({ customerIds: [] }), { ...DEC, customerId: "c1" }), false);
  assert.deepEqual(selectCardIds({ kind: "projects", rows: [project(), project()] }, { ...DEC, customerId: "c1" }, TODAY), ["p1"]);
});

test("Task quá hạn: chưa đóng, Hạn trong kỳ và < hôm nay", () => {
  assert.equal(isOverdueTask(task(), DEC, TODAY), true);
  assert.equal(isOverdueTask(task({ deadline: TODAY }), DEC, TODAY), false, "hạn hôm nay chưa quá hạn");
  assert.equal(isOverdueTask(task({ deadline: "2026-11-30" }), DEC, TODAY), false, "ngoài kỳ");
  assert.equal(isOverdueTask(task({ status: "DONE" }), DEC, TODAY), false);
  assert.equal(isOverdueTask(task({ status: "CANCELLED" }), DEC, TODAY), false);
  assert.equal(isOverdueTask(task({ status: "IN_REVIEW" }), DEC, TODAY), true, "chờ duyệt vẫn chưa đóng");
  assert.equal(isOverdueTask(task({ deadline: null }), DEC, TODAY), false);
  assert.equal(isOverdueTask(task(), { ...DEC, teamUserIds: new Set(["u1"]) }, TODAY), true);
  assert.equal(isOverdueTask(task({ assigneeId: null }), { ...DEC, teamUserIds: new Set(["u1"]) }, TODAY), false);
});

test("Task chờ duyệt: theo trạng thái lúc xem, không theo kỳ", () => {
  assert.equal(isReviewTask(task({ status: "IN_REVIEW", deadline: "2025-01-01" }), DEC), true);
  assert.equal(isReviewTask(task({ status: "IN_PROGRESS" }), DEC), false);
});

test("đã đóng / có Chờ duyệt theo enum đang chạy (OGS-35 chưa gộp → Chờ duyệt 'Chưa có')", () => {
  assert.deepEqual(closedTaskStatuses(["TODO", "IN_PROGRESS", "DONE"]), ["DONE"]);
  assert.deepEqual(closedTaskStatuses(["TODO", "IN_REVIEW", "DONE", "CANCELLED"]), ["DONE", "CANCELLED"]);
  assert.equal(hasReviewStatus(["TODO", "IN_PROGRESS", "DONE"]), false);
  assert.equal(hasReviewStatus(["TODO", "IN_REVIEW", "DONE"]), true);
});

test("AC3: 1 task khớp nhiều điều kiện / lặp lại chỉ đếm 1 lần; thẻ = danh sách", () => {
  const rows = [task({ id: "a" }), task({ id: "a" }), task({ id: "b", status: "DONE" }), task({ id: "c" })];
  const ids = selectCardIds({ kind: "overdue", rows }, DEC, TODAY);
  assert.deepEqual(ids, ["a", "c"]);
  const page = paginate(ids, 1);
  assert.equal(page.total, ids.length);
});

test("AC4: thẻ không có nguồn hiện 'Chưa có', 0 thật vẫn hiện 0", () => {
  assert.equal(cardValueText({ available: false, reason: "x", reasonKey: "CEO_NO_SPACE_REASON" }), CEO_NOT_AVAILABLE);
  assert.equal(cardValueText({ available: true, ids: [] }), "0");
  assert.equal(cardValueText({ available: true, ids: ["a", "b"] }), "2");
});

test("phân trang: trang vượt → trang cuối, rỗng → 1 trang", () => {
  const ids = Array.from({ length: 120 }, (_, i) => `id${i}`);
  const p2 = paginate(ids, 2, 50);
  assert.equal(p2.items[0], "id50");
  assert.equal(p2.pageCount, 3);
  assert.equal(paginate(ids, 9, 50).page, 3);
  assert.deepEqual(paginate([], 4, 50), { items: [], page: 1, pageCount: 1, total: 0 });
});

test("CSV: có tiêu đề, chặn công thức Excel, số dòng = số bản ghi", () => {
  const csv = ceoCsv(
    [
      { id: "1", code: "OGS-1", title: '=HYPERLINK("x")', spaceName: "Ogs", picName: null, due: "2026-12-05", status: "Đang làm", href: "/spaces/s/work-items/1" },
      { id: "2", code: null, title: "Dự án A", spaceName: "Ogs", picName: "Bình", due: null, status: "On track", href: "/spaces/s/projects/2" },
    ],
    "https://os.ogs.vn",
  );
  const lines = csv.split("\r\n");
  assert.equal(lines.length, 3);
  assert.match(lines[0], /^"Mã","Tên"/);
  assert.match(lines[1], /"'=HYPERLINK\(""x""\)"/);
  assert.match(lines[1], /"05\/12\/2026"/);
  assert.match(lines[2], /"https:\/\/os\.ogs\.vn\/spaces\/s\/projects\/2"$/);
});

test("giờ cập nhật hh:mm theo giờ VN", () => {
  assert.equal(vnClock(new Date("2026-12-09T01:05:00Z")), "08:05");
  assert.equal(vnClock(new Date("2026-12-09T17:30:00Z")), "00:30");
});

// ---------- OGS-135: khối Khách hàng + deal chưa có ngày chốt ----------

test("isOpenDealWithoutDue: deal mở không có Hạn → đếm riêng, không vào số chính", () => {
  const noDue = deal({ deadline: null });
  assert.equal(isOpenDealWithoutDue(noDue, DEC), true);
  assert.equal(isDealToClose(noDue, DEC), false);
  assert.equal(isOpenDealWithoutDue(deal(), DEC), false, "có Hạn → không vào dòng chưa có ngày chốt");
  assert.equal(isOpenDealWithoutDue(deal({ deadline: null, stageName: "Won", stagePhase: "WON" }), DEC), false, "deal đã thắng không đếm");
  assert.equal(isOpenDealWithoutDue(noDue, { ...DEC, teamUserIds: new Set(["u9"]) }), false, "PIC ngoài team");
  assert.equal(isOpenDealWithoutDue(noDue, { ...DEC, customerId: "c2" }), false, "khác khách");
});

const SPACES: CrmSpaceFacts[] = [
  { id: "s2", createdAt: 2000 },
  { id: "s1", createdAt: 1000 },
];
const CATALOG: ProfileStatusItem[] = [
  { id: "p1", spaceId: "s1", name: "Pitching", order: 0, active: true, color: "#f00" },
  { id: "a1", spaceId: "s1", name: "Active", order: 1, active: true, color: "#0f0" },
  { id: "x1", spaceId: "s1", name: "Cũ", order: 2, active: false, color: null },
  { id: "p2", spaceId: "s2", name: "pitching ", order: 0, active: true, color: "#00f" },
  { id: "n2", spaceId: "s2", name: "Riêng S2", order: 5, active: true, color: null },
];
const cus = (p: Partial<CustomerFacts> = {}): CustomerFacts => ({
  id: "k1",
  spaceId: "s1",
  createdYmd: "2026-11-02",
  statusId: "p1",
  ownerId: "u1",
  ownerName: "An",
  sourceName: "Inbound",
  ...p,
});

test("summarizeCustomers: tổng, mới trong kỳ, gộp trạng thái theo tên nhiều space, dòng Chưa có trạng thái", () => {
  const rows = [
    cus({ id: "k1" }),
    cus({ id: "k2", spaceId: "s2", statusId: "p2", createdYmd: "2026-12-05" }),
    cus({ id: "k3", statusId: "a1", createdYmd: "2026-12-31" }),
    cus({ id: "k4", statusId: null, ownerId: null, ownerName: null, sourceName: null }),
    cus({ id: "k1" }), // trùng → bỏ
    cus({ id: "k5", spaceId: "s9" }), // space không được xem → bỏ
  ];
  const s = summarizeCustomers(rows, CATALOG, SPACES, DEC);
  assert.equal(s.total, 4);
  assert.equal(s.newInPeriod, 2);
  assert.deepEqual(
    s.statuses.map((r) => [r.key, r.count, r.percent, r.target?.spaceId, r.target?.statusId]),
    [
      ["pitching", 2, 50, "s1", "p1"], // gộp p1 + p2, link ở space tạo sớm nhất (s1)
      ["active", 1, 25, "s1", "a1"],
      ["riêng s2", 0, 0, "s2", "n2"],
      ["none", 1, 25, "s1", "none"],
    ],
  );
  assert.equal(s.statuses.reduce((n, r) => n + r.count, 0), s.total, "tổng các dòng = tổng khách");
  assert.ok(!s.statuses.some((r) => r.key === "cũ"), "trạng thái ngừng dùng không còn khách → ẩn");
  assert.deepEqual(s.byPic, [
    { kind: "item", label: "An", count: 3 },
    { kind: "none", label: null, count: 1 },
  ]);
  assert.deepEqual(s.bySource, [
    { kind: "item", label: "Inbound", count: 3 },
    { kind: "none", label: null, count: 1 },
  ]);
});

test("summarizeCustomers: lọc Team theo PIC (khách chưa có PIC bị loại) và lọc Khách", () => {
  const rows = [cus({ id: "k1", ownerId: "u1" }), cus({ id: "k2", ownerId: "u2" }), cus({ id: "k3", ownerId: null })];
  assert.equal(summarizeCustomers(rows, CATALOG, SPACES, { ...DEC, teamUserIds: new Set(["u1"]) }).total, 1);
  assert.equal(summarizeCustomers(rows, CATALOG, SPACES, { ...DEC, customerId: "k2" }).total, 1);
  assert.equal(summarizeCustomers(rows, CATALOG, SPACES, { ...DEC, customerId: "k9" }).total, 0);
});

test("summarizeCustomers: 0 khách → tổng 0, các dòng 0%, không có dòng Chưa có trạng thái", () => {
  const s = summarizeCustomers([], CATALOG, SPACES, DEC);
  assert.equal(s.total, 0);
  assert.equal(s.newInPeriod, 0);
  assert.ok(s.statuses.length > 0 && s.statuses.every((r) => r.count === 0 && r.percent === 0));
  assert.ok(!s.statuses.some((r) => r.key === "none"));
  assert.deepEqual(s.byPic, []);
  assert.deepEqual(summarizeCustomers([], [], [], DEC).statuses, []);
});

test("topBreakdown: top 5 + Khác + Chưa có", () => {
  const values = ["A", "A", "A", "B", "B", "C", "D", "E", "F", "G", null, ""];
  assert.deepEqual(topBreakdown(values), [
    { kind: "item", label: "A", count: 3 },
    { kind: "item", label: "B", count: 2 },
    { kind: "item", label: "C", count: 1 },
    { kind: "item", label: "D", count: 1 },
    { kind: "item", label: "E", count: 1 },
    { kind: "other", label: null, count: 2 },
    { kind: "none", label: null, count: 2 },
  ]);
});

test("customerStatusHref: mở danh sách khách của space, lọc ?st", () => {
  assert.equal(customerStatusHref({ spaceId: "s1", statusId: "p1" }), "/spaces/s1/customers?st=p1");
  assert.equal(customerStatusHref({ spaceId: "s1", statusId: NONE_STATUS }), "/spaces/s1/customers?st=none");
});
