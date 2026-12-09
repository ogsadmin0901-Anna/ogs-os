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
  hasReviewStatus,
  isDealToClose,
  isOverdueTask,
  isProjectRunning,
  isReviewTask,
  monthPeriod,
  paginate,
  parseCeoQuery,
  selectCardIds,
  vnClock,
  type CeoFilters,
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
  assert.equal(ceoOverviewHref(q), "/ceo?from=2026-12-01&to=2026-12-31&team=t1");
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
  assert.equal(cardValueText({ available: false, reason: "x" }), CEO_NOT_AVAILABLE);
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
