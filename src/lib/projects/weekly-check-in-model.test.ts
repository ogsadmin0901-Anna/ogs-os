// node:test — chạy: node --import tsx --test src/lib/projects/weekly-check-in-model.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  achievedOf,
  BEFORE_PROJECT_WEEK_ERROR,
  buildWeeklyTargetRows,
  clipLabel,
  DIRECTION_REQUIRED_ERROR,
  editableWeekStarts,
  fieldKey,
  INCREASE_REQUIRED_ERROR,
  INVALID_WEEK_ERROR,
  isWeekEditable,
  missingWeekStarts,
  PAST_WEEK_LIMIT_ERROR,
  NEGATIVE_NUMBER_ERROR,
  NO_WEEK_TASKS,
  PLAN_ITEM_INVALID_ERROR,
  planWeeklyWrite,
  resolvePlanItemIds,
  sprintForWeek,
  supplementedOn,
  updatesLiveNumbers,
  validateWeeklyDraft,
  weekLabel,
  weekOf,
  weekOptionLabel,
  weekOptions,
  weekShortLabel,
  weekSprintLabels,
  weekSprintsLabel,
  weekSprintTasks,
  weekWriteError,
  type WeeklyTargetDraft,
  type WeeklyTargetSource,
} from "@/lib/projects/weekly-check-in-model";
import { vnToday } from "@/lib/calendar-time";

const A: WeeklyTargetSource = { id: "a", name: "Người đăng ký", unit: "người", target: 300, actual: 120, sortOrder: 0 };
const B: WeeklyTargetSource = { id: "b", name: "Doanh thu", unit: "đ", target: 1000, actual: null, sortOrder: 1 };
const THIS_WEEK = "2026-11-23";

test("tuần T2–CN: CN vẫn thuộc tuần bắt đầu T2 trước đó; T2 là đầu tuần mới", () => {
  assert.deepEqual(weekOf("2026-11-29"), { weekStart: "2026-11-23", weekEnd: "2026-11-29", prevWeekStart: "2026-11-16", nextWeekStart: "2026-11-30" });
  assert.equal(weekOf("2026-11-30").weekStart, "2026-11-30");
  assert.equal(weekOf("2026-11-27").weekStart, "2026-11-23");
});

test("giờ VN qua nửa đêm: 17:30 UTC CN = 00:30 T2 giờ VN → đã sang tuần mới", () => {
  const today = vnToday(new Date("2026-11-29T17:30:00Z"));
  assert.equal(today, "2026-11-30");
  assert.equal(weekOf(today).weekStart, "2026-11-30");
  assert.equal(weekOf(vnToday(new Date("2026-11-29T16:59:00Z"))).weekStart, "2026-11-23");
});

test("AC7 — sửa được đến hết CN; qua tuần mới chỉ xem", () => {
  assert.equal(isWeekEditable(THIS_WEEK, "2026-11-23"), true);
  assert.equal(isWeekEditable(THIS_WEEK, "2026-11-29"), true);
  assert.equal(isWeekEditable(THIS_WEEK, "2026-11-30"), false);
  assert.equal(isWeekEditable(THIS_WEEK, "2026-11-22"), false);
});

test("nhãn tuần: cùng năm / khác năm", () => {
  assert.equal(weekLabel("2026-11-23"), "23/11 – 29/11/2026");
  assert.equal(weekLabel("2026-12-28"), "28/12/2026 – 03/01/2027");
});

test("Đạt = số mới − số lúc bắt đầu; chưa có số đầu = 0; chưa có số mới → null; không lệch số lẻ", () => {
  assert.equal(achievedOf(120, 150), 30);
  assert.equal(achievedOf(null, 40), 40);
  assert.equal(achievedOf(100, null), null);
  assert.equal(achievedOf(0.1, 0.3), 0.2);
  assert.equal(achievedOf(50, 40), -10);
  assert.ok(Object.is(achievedOf(5, 5), 0));
});

test("AC4 — plan tuần trước đặt A tăng 10 → ô Đặt của A = 10 (chỉ xem); số đầu tuần = số mới tuần trước", () => {
  const rows = buildWeeklyTargetRows({
    weekStart: THIS_WEEK,
    targets: [A, B],
    current: null,
    previous: {
      weekStart: "2026-11-16",
      targets: [{ targetId: "a", planned: 5, actualBefore: 100, actualAfter: 110, nextIncrease: 10 }],
    },
  });
  assert.equal(rows[0].planned, 10);
  assert.equal(rows[0].plannedFromPlan, true);
  assert.equal(rows[0].actualBefore, 110);
  assert.equal(achievedOf(rows[0].actualBefore, 125), 15);
  // B thêm sau khi lập plan → tự nhập, số đầu tuần = số hiện tại.
  assert.equal(rows[1].planned, null);
  assert.equal(rows[1].plannedFromPlan, false);
  assert.equal(rows[1].actualBefore, null);
});

test("check-in trước cách 2 tuần → không phải plan của tuần này: ô Đặt để trống, số đầu tuần vẫn lấy số mới lần trước", () => {
  const rows = buildWeeklyTargetRows({
    weekStart: THIS_WEEK,
    targets: [A],
    current: null,
    previous: { weekStart: "2026-11-09", targets: [{ targetId: "a", planned: null, actualBefore: 90, actualAfter: 100, nextIncrease: 10 }] },
  });
  assert.equal(rows[0].planned, null);
  assert.equal(rows[0].plannedFromPlan, false);
  assert.equal(rows[0].actualBefore, 100);
});

test("AC7 — đã gửi tuần này: giữ số đầu tuần đã chụp, hiện lại số đã nhập; chưa từng check-in → số hiện tại", () => {
  const rows = buildWeeklyTargetRows({
    weekStart: THIS_WEEK,
    targets: [{ ...A, actual: 150 }, B],
    current: { weekStart: THIS_WEEK, targets: [{ targetId: "a", planned: 20, actualBefore: 120, actualAfter: 150, nextIncrease: 30 }] },
    previous: null,
  });
  assert.deepEqual(
    { planned: rows[0].planned, before: rows[0].actualBefore, after: rows[0].actualAfter, inc: rows[0].nextIncrease, fromPlan: rows[0].plannedFromPlan },
    { planned: 20, before: 120, after: 150, inc: 30, fromPlan: false },
  );
  assert.equal(rows[1].actualBefore, null);
  assert.equal(rows[1].nextIncrease, null);
});

const draft = (over: Partial<WeeklyTargetDraft> = {}): WeeklyTargetDraft => ({
  targetId: "a",
  planned: "",
  plannedFromPlan: false,
  actualAfter: "",
  nextIncrease: "0",
  ...over,
});

test("AC5 — mức tăng trống / định hướng trống → không gửi, báo lỗi tại ô, nhảy về bước 4", () => {
  const r = validateWeeklyDraft([draft({ nextIncrease: "" }), draft({ targetId: "b", nextIncrease: "5" })], "  ");
  assert.equal(r.ok, false);
  if (r.ok) return;
  assert.equal(r.errors.fields[fieldKey("a", "nextIncrease")], INCREASE_REQUIRED_ERROR);
  assert.equal(r.errors.fields[fieldKey("b", "nextIncrease")], undefined);
  assert.equal(r.errors.direction, DIRECTION_REQUIRED_ERROR);
  assert.equal(r.errors.firstStep, 3);
});

test("G6 — mức tăng được nhập 0; mức tăng âm báo lỗi", () => {
  const ok = validateWeeklyDraft([draft({ nextIncrease: "0" })], "Tập trung kênh Zalo");
  assert.equal(ok.ok, true);
  if (ok.ok) assert.deepEqual(ok.values, { targets: [{ targetId: "a", planned: null, actualAfter: null, nextIncrease: 0 }], direction: "Tập trung kênh Zalo" });
  const bad = validateWeeklyDraft([draft({ nextIncrease: "-1" })], "x");
  assert.equal(bad.ok, false);
  if (!bad.ok) assert.equal(bad.errors.fields[fieldKey("a", "nextIncrease")], NEGATIVE_NUMBER_ERROR);
});

test("số sai ở bước 1 → nhảy về bước 1; số thực tế được âm, ô Đặt không được âm; số kiểu Việt", () => {
  const r = validateWeeklyDraft([draft({ planned: "-2", actualAfter: "-3" })], "x");
  assert.equal(r.ok, false);
  if (!r.ok) {
    assert.equal(r.errors.firstStep, 0);
    assert.equal(r.errors.fields[fieldKey("a", "planned")], NEGATIVE_NUMBER_ERROR);
    assert.equal(r.errors.fields[fieldKey("a", "actualAfter")], undefined);
  }
  const ok = validateWeeklyDraft([draft({ planned: "1.500", actualAfter: "12,5", nextIncrease: "10" })], "x");
  assert.equal(ok.ok, true);
  if (ok.ok) assert.deepEqual(ok.values.targets[0], { targetId: "a", planned: 1500, actualAfter: 12.5, nextIncrease: 10 });
});

test("ô Đặt lấy từ plan → bỏ qua chữ trong ô", () => {
  assert.equal(validateWeeklyDraft([draft({ plannedFromPlan: true, planned: "abc" })], "x").ok, true);
});

test("ghi server: Đặt từ plan dùng số của plan; ô số mới trống giữ số hiện tại và không ghi đè chỉ tiêu", () => {
  const rows = buildWeeklyTargetRows({
    weekStart: THIS_WEEK,
    targets: [A, B],
    current: null,
    previous: { weekStart: "2026-11-16", targets: [{ targetId: "a", planned: null, actualBefore: 100, actualAfter: 110, nextIncrease: 10 }] },
  });
  const r = planWeeklyWrite(rows, [A, B], [
    { targetId: "a", planned: 999, actualAfter: 130, nextIncrease: 15 },
    { targetId: "b", planned: 200, actualAfter: null, nextIncrease: 0 },
  ]);
  assert.equal(r.ok, true);
  if (!r.ok) return;
  assert.deepEqual(r.rows[0], {
    targetId: "a",
    targetName: "Người đăng ký",
    unit: "người",
    planned: 10,
    actualBefore: 110,
    actualAfter: 130,
    nextIncrease: 15,
    sortOrder: 0,
    writeActual: true,
    writeStatus: false,
    status: null,
  });
  assert.equal(r.rows[1].planned, 200);
  assert.equal(r.rows[1].actualAfter, null);
  assert.equal(r.rows[1].writeActual, false);
  assert.equal(r.rows[1].unit, "đ");
});

test("ghi server: thiếu mức tăng của 1 chỉ tiêu, chỉ tiêu lạ, gửi trùng, số âm → lỗi", () => {
  const rows = buildWeeklyTargetRows({ weekStart: THIS_WEEK, targets: [A, B], current: null, previous: null });
  const inc = (targetId: string, nextIncrease = 0) => ({ targetId, planned: null, actualAfter: null, nextIncrease });
  assert.equal(planWeeklyWrite(rows, [A, B], [inc("a")]).ok, false);
  assert.equal(planWeeklyWrite(rows, [A, B], [inc("a"), inc("b"), inc("zzz")]).ok, false);
  assert.equal(planWeeklyWrite(rows, [A, B], [inc("a"), inc("a"), inc("b")]).ok, false);
  assert.equal(planWeeklyWrite(rows, [A, B], [inc("a", -1), inc("b")]).ok, false);
  assert.equal(planWeeklyWrite(rows, [A, B], [inc("a"), inc("b")]).ok, true);
  assert.deepEqual(planWeeklyWrite([], [], []), { ok: true, rows: [] });
});

const sprint = (id: string, startDate: string | null, endDate: string | null, status = "PLANNING") => ({ id, name: id, status, startDate, endDate });

test("G1 — sprint của tuần: trùng ngày nhiều nhất; tuần sau bỏ sprint đã hoàn thành", () => {
  const sprints = [
    sprint("s47", "2026-11-16", "2026-11-22", "COMPLETED"),
    sprint("s48", "2026-11-23", "2026-11-29", "ACTIVE"),
    sprint("s49", "2026-11-30", "2026-12-06"),
    sprint("noDate", null, null),
  ];
  assert.equal(sprintForWeek(sprints, "2026-11-23", { openOnly: false, fallbackActive: true })?.id, "s48");
  assert.equal(sprintForWeek(sprints, "2026-11-30", { openOnly: true, fallbackActive: false })?.id, "s49");
  assert.equal(sprintForWeek(sprints, "2026-11-16", { openOnly: true, fallbackActive: false }), null);
  assert.equal(sprintForWeek(sprints, "2026-11-16", { openOnly: false, fallbackActive: false })?.id, "s47");
});

test("AC6 — tuần sau chưa có sprint → null (US ở Backlog); tuần này không khớp ngày → sprint đang chạy", () => {
  const sprints = [sprint("s48", "2026-11-23", "2026-11-29", "ACTIVE")];
  assert.equal(sprintForWeek(sprints, "2026-11-30", { openOnly: true, fallbackActive: false }), null);
  assert.equal(sprintForWeek([sprint("x", null, null, "ACTIVE")], "2026-11-23", { openOnly: false, fallbackActive: true })?.id, "x");
  assert.equal(sprintForWeek([], "2026-11-23", { openOnly: false, fallbackActive: true }), null);
});

test("sprint 2 tuần: tuần sau vẫn là chính sprint đó; trùng bằng nhau → sprint bắt đầu muộn hơn", () => {
  const twoWeeks = [sprint("long", "2026-11-23", "2026-12-06", "ACTIVE")];
  assert.equal(sprintForWeek(twoWeeks, "2026-11-30", { openOnly: true, fallbackActive: false })?.id, "long");
  const split = [sprint("early", "2026-11-20", "2026-11-26"), sprint("late", "2026-11-26", "2026-12-02")];
  // early trùng 23→26 (4 ngày), late trùng 26→29 (4 ngày) → late.
  assert.equal(sprintForWeek(split, "2026-11-23", { openOnly: false, fallbackActive: false })?.id, "late");
});

test("plan US: việc mới chọn không hợp lệ → lỗi; việc cũ trong plan nay rời dự án → lặng lẽ bỏ, không kẹt", () => {
  const none = new Set<string>();
  assert.deepEqual(resolvePlanItemIds({ requested: ["x"], valid: none, existing: [], hidden: none }), { ok: false, error: PLAN_ITEM_INVALID_ERROR });
  assert.deepEqual(resolvePlanItemIds({ requested: ["a", "old", "a"], valid: new Set(["a"]), existing: ["old"], hidden: none }), {
    ok: true,
    ids: ["a"],
    validIds: ["a"],
  });
  assert.deepEqual(resolvePlanItemIds({ requested: [], valid: none, existing: [], hidden: none }), { ok: true, ids: [], validIds: [] });
});

test("plan US: việc trong plan người gửi không xem được (mức bảo mật) → giữ nguyên, không bị xoá khi gửi lại", () => {
  const r = resolvePlanItemIds({ requested: ["a"], valid: new Set(["a"]), existing: ["a", "secret"], hidden: new Set(["secret"]) });
  assert.deepEqual(r, { ok: true, ids: ["a", "secret"], validIds: ["a"] });
});

// ---------- EXC-1828: trạng thái từng chỉ tiêu ----------

test("EXC-1828 AC2 — chọn 'Có rủi ro' cho A, bỏ trống B → A ghi AT_RISK, B null (giữ trạng thái cũ); mở lại tuần đó A điền sẵn", () => {
  const a = { ...A, status: "ON_TRACK" };
  const b = { ...B, status: "ON_TRACK" };
  const rows = buildWeeklyTargetRows({ weekStart: THIS_WEEK, targets: [a, b], current: null, previous: null });
  assert.equal(rows[0].status, null);
  assert.equal(rows[0].currentStatus, "ON_TRACK");
  const write = planWeeklyWrite(rows, [a, b], [
    { targetId: "a", planned: null, actualAfter: null, nextIncrease: 0, status: "AT_RISK" },
    { targetId: "b", planned: null, actualAfter: null, nextIncrease: 0 },
  ]);
  assert.equal(write.ok, true);
  if (!write.ok) return;
  assert.equal(write.rows[0].status, "AT_RISK");
  assert.equal(write.rows[1].status, null);
  const reopened = buildWeeklyTargetRows({
    weekStart: THIS_WEEK,
    targets: [{ ...a, status: "AT_RISK" }, b],
    current: { weekStart: THIS_WEEK, targets: write.rows.map((r) => ({ ...r })) },
    previous: null,
  });
  assert.equal(reopened[0].status, "AT_RISK");
  assert.equal(reopened[1].status, null);
  assert.equal(reopened[1].currentStatus, "ON_TRACK");
});

test("EXC-1828 AC1 — chỉ tiêu / check-in cũ chưa có trạng thái → 'Chưa cập nhật', không lỗi; mã lạ hay PENDING coi như không chọn", () => {
  const rows = buildWeeklyTargetRows({
    weekStart: THIS_WEEK,
    targets: [A, { ...B, status: "WEIRD" }],
    current: { weekStart: THIS_WEEK, targets: [{ targetId: "a", planned: null, actualBefore: 1, actualAfter: 2, nextIncrease: 0 }] },
    previous: null,
  });
  assert.equal(rows[0].currentStatus, "PENDING");
  assert.equal(rows[0].status, null);
  assert.equal(rows[1].currentStatus, "PENDING");
  const write = planWeeklyWrite(rows, [A, B], [
    { targetId: "a", planned: null, actualAfter: null, nextIncrease: 0, status: "PENDING" },
    { targetId: "b", planned: null, actualAfter: null, nextIncrease: 0, status: "NOPE" },
  ]);
  assert.equal(write.ok && write.rows.every((r) => r.status === null), true);
});

test("EXC-1828 — ô Trạng thái ở bước 1 không bắt buộc: chỉ gửi status khi có chọn", () => {
  const ok = validateWeeklyDraft([draft({ status: "DONE" }), draft({ targetId: "b" })], "Định hướng");
  assert.equal(ok.ok, true);
  if (!ok.ok) return;
  assert.equal(ok.values.targets[0].status, "DONE");
  assert.equal("status" in ok.values.targets[1], false);
});

// ---------- EXC-1948: bổ sung / sửa check-in tuần đã qua ----------

// Hôm nay T2 30/11/2026 → tuần đang chạy W = 30/11; W−1 = 23/11 … W−4 = 02/11; W−5 = 26/10.
const TODAY = "2026-11-30";
const W = "2026-11-30";
const W1 = "2026-11-23";
const W2 = "2026-11-16";
const W3 = "2026-11-09";
const W4 = "2026-11-02";
const W5 = "2026-10-26";

test("EXC-1948 G1 — tuần được bổ sung / sửa: tuần đang chạy + 4 tuần trước; dự án mới chỉ từ tuần tạo dự án", () => {
  assert.deepEqual(editableWeekStarts(TODAY, "2025-01-01"), [W, W1, W2, W3, W4]);
  assert.deepEqual(editableWeekStarts(TODAY, null), [W, W1, W2, W3, W4]);
  // Tạo dự án Thứ 4 18/11 → tuần tạo là 16/11.
  assert.deepEqual(editableWeekStarts(TODAY, "2026-11-18"), [W, W1, W2]);
  assert.deepEqual(editableWeekStarts("2026-12-03", "2026-12-01"), [W]);
});

test("EXC-1948 AC3 — server chặn tuần W−5, tuần trước khi tạo dự án, tuần tương lai, ngày không phải T2", () => {
  assert.equal(weekWriteError(W4, TODAY, null), null);
  assert.equal(weekWriteError(W, TODAY, null), null);
  assert.equal(weekWriteError(W5, TODAY, null), PAST_WEEK_LIMIT_ERROR);
  assert.equal(PAST_WEEK_LIMIT_ERROR, "Chỉ bổ sung hoặc sửa được check-in trong 4 tuần gần nhất.");
  assert.equal(weekWriteError(W3, TODAY, "2026-11-18"), BEFORE_PROJECT_WEEK_ERROR);
  assert.equal(weekWriteError(W5, TODAY, "2026-11-18"), PAST_WEEK_LIMIT_ERROR);
  assert.equal(weekWriteError("2026-12-07", TODAY, null), INVALID_WEEK_ERROR);
  assert.equal(weekWriteError("2026-11-25", TODAY, null), INVALID_WEEK_ERROR);
});

test("EXC-1948 — ô Tuần: nhãn Đang chạy / Đã check-in / Chưa check-in; tuần thiếu chỉ tính tuần đã qua", () => {
  const options = weekOptions(TODAY, null, new Set([W1, W3]));
  assert.deepEqual(
    options.map((o) => [o.weekStart, o.state]),
    [
      [W, "running"],
      [W1, "sent"],
      [W2, "missing"],
      [W3, "sent"],
      [W4, "missing"],
    ],
  );
  assert.deepEqual(missingWeekStarts(options), [W2, W4]);
  // Tuần đang chạy chưa gửi không bị tính là "thiếu".
  assert.deepEqual(missingWeekStarts(weekOptions(TODAY, "2026-11-25", new Set())), [W1]);
  assert.equal(weekShortLabel(W1), "23/11 – 29/11");
});

test("EXC-1948 AC1 — biên 23:59 CN giờ VN: tạo trước hết CN là đúng hạn; sau đó ghi 'Bổ sung ngày'", () => {
  // CN 29/11 23:59:59 giờ VN = 16:59:59 UTC.
  assert.equal(supplementedOn(W1, new Date("2026-11-29T16:59:59Z")), null);
  // T2 30/11 00:00 giờ VN = 17:00 UTC CN.
  assert.equal(supplementedOn(W1, new Date("2026-11-29T17:00:00Z")), "2026-11-30");
  // 01:00 UTC 02/12 = 08:00 02/12 giờ VN; 18:00 UTC 01/12 = 01:00 02/12 giờ VN.
  assert.equal(supplementedOn(W2, new Date("2026-12-01T18:00:00Z")), "2026-12-02");
  assert.equal(supplementedOn(W, new Date("2026-11-30T03:00:00Z")), null);
});

test("EXC-1948 G2 — số hiện tại chỉ đổi khi là tuần mới nhất đã check-in (hoặc mới hơn)", () => {
  assert.equal(updatesLiveNumbers(W3, W1), false);
  assert.equal(updatesLiveNumbers(W1, W1), true);
  assert.equal(updatesLiveNumbers(W, W1), true);
  assert.equal(updatesLiveNumbers(W2, null), true);
});

test("EXC-1948 mục 9 — chèn W−2 giữa W−3 và W−1: Đạt tính từ số của W−3, Đặt = mức tăng của W−3", () => {
  const rows = buildWeeklyTargetRows({
    weekStart: W2,
    targets: [{ ...A, actual: 50 }],
    current: null,
    previous: { weekStart: W3, targets: [{ targetId: "a", planned: null, actualBefore: 10, actualAfter: 20, nextIncrease: 7 }] },
    next: { weekStart: W1, targets: [{ targetId: "a", planned: 5, actualBefore: 40, actualAfter: 50, nextIncrease: 5 }] },
    past: true,
  });
  assert.equal(rows[0].actualBefore, 20);
  assert.equal(rows[0].planned, 7);
  assert.equal(rows[0].plannedFromPlan, true);
  // Ô số thực tế trống → giữ số đầu tuần (Đạt 0), không lấy số hiện tại 50 của tuần sau.
  assert.equal(rows[0].fallbackAfter, 20);
});

test("EXC-1948 mục 9 — bổ sung tuần đầu tiên (chưa có check-in trước): số đầu tuần = số ban đầu ghi ở check-in sau", () => {
  const rows = buildWeeklyTargetRows({
    weekStart: W3,
    targets: [{ ...A, actual: 50 }],
    current: null,
    previous: null,
    next: { weekStart: W1, targets: [{ targetId: "a", planned: null, actualBefore: 15, actualAfter: 50, nextIncrease: 5 }] },
    past: true,
  });
  assert.equal(rows[0].actualBefore, 15);
  assert.equal(rows[0].planned, null);
});

test("EXC-1948 AC4 — bổ sung W−3 với số 30 khi W−1 đã có 50: chỉ lưu vào W−3, không ghi số / trạng thái chỉ tiêu", () => {
  const targets = [{ ...A, actual: 50 }];
  const rows = buildWeeklyTargetRows({
    weekStart: W3,
    targets,
    current: null,
    previous: null,
    next: { weekStart: W1, targets: [{ targetId: "a", planned: null, actualBefore: 15, actualAfter: 50, nextIncrease: 5 }] },
    past: true,
  });
  const r = planWeeklyWrite(rows, targets, [{ targetId: "a", planned: 10, actualAfter: 30, nextIncrease: 5, status: "AT_RISK" }], {
    live: updatesLiveNumbers(W3, W1),
  });
  assert.equal(r.ok, true);
  if (!r.ok) return;
  assert.equal(r.rows[0].actualAfter, 30);
  assert.equal(r.rows[0].status, "AT_RISK");
  assert.equal(r.rows[0].writeActual, false);
  assert.equal(r.rows[0].writeStatus, false);
});

test("EXC-1948 AC5 — sửa W−1 (tuần mới nhất) thành 60: giữ số đầu tuần đã chụp, ghi 60 vào chỉ tiêu", () => {
  const targets = [{ ...A, actual: 50 }];
  const mine = { weekStart: W1, targets: [{ targetId: "a", planned: 5, actualBefore: 40, actualAfter: 50, nextIncrease: 5 }] };
  const rows = buildWeeklyTargetRows({ weekStart: W1, targets, current: mine, previous: null, next: null, past: true });
  assert.equal(rows[0].actualBefore, 40);
  assert.equal(rows[0].fallbackAfter, 50);
  const r = planWeeklyWrite(rows, targets, [{ targetId: "a", planned: 5, actualAfter: 60, nextIncrease: 20, status: "ON_TRACK" }], {
    live: updatesLiveNumbers(W1, W1),
  });
  assert.equal(r.ok, true);
  if (!r.ok) return;
  assert.deepEqual([r.rows[0].actualAfter, r.rows[0].writeActual, r.rows[0].writeStatus], [60, true, true]);
});

test("EXC-1948 — sửa tuần cũ để trống ô số thực tế: giữ số đã lưu của tuần đó", () => {
  const targets = [{ ...A, actual: 99 }];
  const mine = { weekStart: W3, targets: [{ targetId: "a", planned: null, actualBefore: 10, actualAfter: 20, nextIncrease: 5 }] };
  const rows = buildWeeklyTargetRows({ weekStart: W3, targets, current: mine, previous: null, next: null, past: true });
  const r = planWeeklyWrite(rows, targets, [{ targetId: "a", planned: null, actualAfter: null, nextIncrease: 8 }], { live: false });
  assert.equal(r.ok, true);
  if (r.ok) assert.deepEqual([r.rows[0].actualAfter, r.rows[0].nextIncrease, r.rows[0].writeActual], [20, 8, false]);
});

test("EXC-1948 AC9 — tuần đang chạy giữ như cũ: ô trống = số hiện tại, có nhập thì ghi vào chỉ tiêu", () => {
  const rows = buildWeeklyTargetRows({ weekStart: W, targets: [A], current: null, previous: null });
  assert.equal(rows[0].fallbackAfter, 120);
  const r = planWeeklyWrite(rows, [A], [{ targetId: "a", planned: null, actualAfter: 130, nextIncrease: 0 }]);
  assert.equal(r.ok, true);
  if (r.ok) assert.equal(r.rows[0].writeActual, true);
});

// ---------- EXC-2034: việc trong tuần theo sprint của tuần ----------

const TUAN_48 = { weekStart: "2026-11-23", nextWeekStart: "2026-11-30", started: true };
const task = (id: string, current: ReturnType<typeof sprint> | null, history: ReturnType<typeof sprint>[]) => ({
  id,
  sprint: current,
  sprintHistory: history.map((s) => ({ sprint: s })),
});

test("AC1 — sprint tuần cũ đã kết thúc, việc đã sang sprint sau / xong: vẫn đủ việc, có tên sprint", () => {
  const s48 = sprint("Sprint 48", "2026-11-23", "2026-11-29", "COMPLETED");
  const s49 = sprint("Sprint 49", "2026-11-30", "2026-12-06", "ACTIVE");
  const r = weekSprintTasks([task("a", s48, [s48]), task("b", s49, [s48, s49]), task("c", null, [s48]), task("x", s49, [s49])], TUAN_48);
  assert.deepEqual(r.tasks.map((t) => t.id), ["a", "b", "c"]);
  assert.deepEqual(r.sprints, [{ id: "Sprint 48", name: "Sprint 48" }]);
  assert.equal(weekSprintsLabel(r.sprints), "Sprint 48");
});

test("AC2 — tuần dính 2 sprint: lấy việc cả 2, không lặp việc, tên cả 2 theo thứ tự bắt đầu", () => {
  const cu = sprint("Sprint cũ", "2026-11-16", "2026-11-25", "COMPLETED");
  const moi = sprint("Sprint mới", "2026-11-26", "2026-12-05", "ACTIVE");
  const r = weekSprintTasks([task("b", moi, [moi]), task("a", moi, [cu, moi]), task("c", null, [cu])], TUAN_48);
  assert.deepEqual(r.tasks.map((t) => t.id), ["b", "a", "c"]);
  assert.equal(weekSprintsLabel(r.sprints), "Sprint cũ, Sprint mới");
});

test("AC3 — sprint của space khác, sprint chưa đặt ngày kết thúc vẫn tính theo ngày", () => {
  const khac = sprint("Space khác S12", "2026-11-20", "2026-11-27", "COMPLETED");
  const moKetThuc = sprint("Không hạn", "2026-11-01", null);
  const r = weekSprintTasks([task("a", null, [khac]), task("b", moKetThuc, [])], TUAN_48);
  assert.deepEqual(r.tasks.map((t) => t.id), ["a", "b"]);
});

test("AC4 — không sprint nào trùng tuần (hoặc sprint thiếu ngày bắt đầu) → rỗng, hiện câu báo", () => {
  const truoc = sprint("S46", "2026-11-09", "2026-11-22", "COMPLETED");
  const sau = sprint("S49", "2026-11-30", "2026-12-06");
  const r = weekSprintTasks([task("a", sau, [truoc, sau]), task("b", sprint("Chưa ngày", null, null), []), task("c", null, [])], TUAN_48);
  assert.deepEqual(r, { sprints: [], tasks: [] });
  assert.equal(weekSprintsLabel([]), "");
  assert.equal(NO_WEEK_TASKS, "Tuần này dự án chưa có việc trong sprint");
});

test("AC5 — tuần đang chạy: sprint đang chạy quá hạn (chưa Complete) vẫn là sprint của tuần, như trước", () => {
  const quaHan = sprint("S47", "2026-11-09", "2026-11-22", "ACTIVE");
  const r = weekSprintTasks([task("a", quaHan, [quaHan])], TUAN_48);
  assert.deepEqual(r.tasks.map((t) => t.id), ["a"]);
  assert.equal(weekSprintsLabel(r.sprints), "S47");
});

// ---------- EXC-2042: tên sprint ở ô "Tuần" và "Check-in trước đây" ----------

const HOM_NAY = "2026-12-02"; // tuần đang chạy 30/11 – 06/12

test("EXC-2042 AC1 — tuần trùng 1 sprint, chưa check-in: \"T.11-04 · 23/11 – 29/11 · Chưa check-in\"", () => {
  // Spec ghi ví dụ 24/11 – 30/11 (lịch năm khác); năm 2026 tuần T2–CN là 23/11 – 29/11.
  const s = sprint("T.11-04", "2026-11-23", "2026-11-29", "COMPLETED");
  const labels = weekSprintLabels([task("a", null, [s])], ["2026-11-23"], HOM_NAY);
  assert.equal(labels.get("2026-11-23"), "T.11-04");
  assert.equal(weekOptionLabel("2026-11-23", "missing", labels.get("2026-11-23") ?? ""), "T.11-04 · 23/11 – 29/11 · Chưa check-in");
  assert.equal(weekOptionLabel("2026-11-23", "sent", "T.11-04"), "T.11-04 · 23/11 – 29/11 · Đã check-in");
});

test("EXC-2042 AC2 — tuần trùng 2 sprint của 2 space: ghép 2 tên bằng dấu phẩy, mỗi sprint 1 lần", () => {
  const exc = sprint("EXC S48", "2026-11-23", "2026-11-29", "COMPLETED");
  const crm = sprint("CRM S12", "2026-11-18", "2026-11-25", "COMPLETED");
  const labels = weekSprintLabels([task("a", exc, [exc]), task("b", null, [crm]), task("c", exc, [crm, exc])], ["2026-11-23"], HOM_NAY);
  assert.equal(labels.get("2026-11-23"), "CRM S12, EXC S48");
  assert.equal(weekOptionLabel("2026-11-23", "sent", labels.get("2026-11-23") ?? ""), "CRM S12, EXC S48 · 23/11 – 29/11 · Đã check-in");
});

test("EXC-2042 AC3 — tuần không có sprint / chỉ sprint thiếu ngày bắt đầu: chỉ ngày + trạng thái, không \"·\" thừa", () => {
  const thieuNgay = sprint("Chưa ngày", null, "2026-11-20");
  const labels = weekSprintLabels([task("a", thieuNgay, [thieuNgay]), task("b", null, [])], ["2026-11-16", "2026-11-30"], HOM_NAY);
  assert.equal(labels.get("2026-11-16"), "");
  assert.equal(weekOptionLabel("2026-11-16", "missing", ""), "16/11 – 22/11 · Chưa check-in");
  assert.equal(weekOptionLabel("2026-11-30", "running", "   "), "30/11 – 06/12 · Đang chạy");
});

test("EXC-2042 — mỗi tuần lấy đúng sprint của tuần đó; tuần lặp lại chỉ tính 1 lần; khớp bước 2", () => {
  const s47 = sprint("S47", "2026-11-16", "2026-11-22", "COMPLETED");
  const s48 = sprint("S48", "2026-11-23", "2026-11-29", "COMPLETED");
  const tasks = [task("a", s48, [s47, s48])];
  const labels = weekSprintLabels(tasks, ["2026-11-23", "2026-11-16", "2026-11-23", "2026-11-09"], HOM_NAY);
  assert.deepEqual([...labels.entries()], [["2026-11-23", "S48"], ["2026-11-16", "S47"], ["2026-11-09", ""]]);
  const buoc2 = weekSprintTasks(tasks, { weekStart: "2026-11-16", nextWeekStart: "2026-11-23", started: true });
  assert.equal(weekSprintsLabel(buoc2.sprints), labels.get("2026-11-16"));
});

test("EXC-2042 AC5 — tên sprint dài bị cắt \"…\", tên ngắn giữ nguyên", () => {
  const dai = "Sprint tổng hợp chiến dịch khuyến mãi cuối năm toàn hệ thống";
  const cut = clipLabel(dai);
  assert.equal([...cut].length <= 40, true);
  assert.equal(cut.endsWith("…"), true);
  assert.equal(weekOptionLabel("2026-11-23", "missing", dai), `${cut} · 23/11 – 29/11 · Chưa check-in`);
  assert.equal(clipLabel("T.11-04"), "T.11-04");
  assert.equal(clipLabel("a".repeat(40)), "a".repeat(40));
  assert.equal(clipLabel("a".repeat(41)), `${"a".repeat(39)}…`);
});
