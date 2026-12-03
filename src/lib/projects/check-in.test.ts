// node:test — chạy: npx tsx --test src/lib/projects/check-in.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CHECK_IN_STATUSES,
  checkInDateLabel,
  isCheckInStatus,
  planCheckInTargets,
  readCheckInNumber,
  isValidCheckInValue,
  CHECK_IN_NUMBER_MAX,
  toProjectStatus,
  toCheckInStatus,
  TARGET_STATUS_OPTIONS,
  TARGET_STATUS_UNSET,
} from "@/lib/projects/check-in";
import { GOAL_STATUSES } from "@/lib/goal-status";
import { compareDiscoveryRows } from "@/lib/projects/discovery-tab";

const TARGETS = [
  { id: "t1", name: "Người đăng ký", unit: "người", actual: 50, sortOrder: 0 },
  { id: "t2", name: "Doanh thu", unit: "", actual: null, sortOrder: 1 },
];

test("bộ trạng thái = bộ của Goal; check-in không chọn được 'Chưa cập nhật' (PENDING)", () => {
  assert.deepEqual([...CHECK_IN_STATUSES], GOAL_STATUSES.filter((s) => s !== "PENDING"));
  assert.equal(isCheckInStatus("PENDING"), false);
  assert.equal(isCheckInStatus("AT_RISK"), true);
  assert.equal(isCheckInStatus("NOT_UPDATED"), false);
});

test("AC6 — dự án cũ / giá trị lạ → 'Chưa cập nhật'", () => {
  assert.equal(toProjectStatus("PENDING"), "PENDING");
  assert.equal(toProjectStatus(""), "PENDING");
  assert.equal(toProjectStatus(null), "PENDING");
  assert.equal(toProjectStatus("DONE"), "DONE");
});

test("nhãn ngày check-in theo giờ VN (UTC+7)", () => {
  assert.equal(checkInDateLabel(null), "Chưa check-in");
  // 18:30 UTC ngày 16/11 = 01:30 sáng 17/11 giờ VN.
  assert.equal(checkInDateLabel("2026-11-16T18:30:00.000Z"), "Check-in 17/11");
  assert.equal(checkInDateLabel(new Date("2026-01-05T03:00:00.000Z")), "Check-in 05/01");
  assert.equal(checkInDateLabel("không phải ngày"), "Chưa check-in");
});

test("AC7 — nhập số mới 80 cho chỉ tiêu đang 50 → dòng 50 → 80, chụp tên + đơn vị", () => {
  const plan = planCheckInTargets(TARGETS, [{ targetId: "t1", value: 80 }]);
  assert.deepEqual(plan, {
    ok: true,
    rows: [{ targetId: "t1", targetName: "Người đăng ký", unit: "người", valueBefore: 50, valueAfter: 80, sortOrder: 0 }],
  });
});

test("AC8 — không nhập số nào → không có dòng chỉ tiêu", () => {
  assert.deepEqual(planCheckInTargets(TARGETS, []), { ok: true, rows: [] });
});

test("số âm, số thập phân được nhận; chỉ tiêu chưa có số → trước = null; không đơn vị → null", () => {
  const plan = planCheckInTargets(TARGETS, [
    { targetId: "t2", value: -12.5 },
    { targetId: "t1", value: 0 },
  ]);
  assert.ok(plan.ok);
  assert.deepEqual(
    plan.rows.map((r) => [r.targetId, r.valueBefore, r.valueAfter, r.unit]),
    [
      ["t1", 50, 0, "người"],
      ["t2", null, -12.5, null],
    ],
  );
});

test("chỉ tiêu không thuộc dự án / gửi trùng / số không hợp lệ → lỗi, không ghi gì", () => {
  assert.equal(planCheckInTargets(TARGETS, [{ targetId: "khac", value: 1 }]).ok, false);
  assert.equal(planCheckInTargets(TARGETS, [{ targetId: "t1", value: 1 }, { targetId: "t1", value: 2 }]).ok, false);
  assert.equal(planCheckInTargets(TARGETS, [{ targetId: "t1", value: Number.NaN }]).ok, false);
  assert.equal(planCheckInTargets(TARGETS, [{ targetId: "t1", value: Number.POSITIVE_INFINITY }]).ok, false);
});

test("AC13 — tab Discovery: 'Cần quyết định' trước, rồi ưu tiên giảm dần, rồi mới nhất", () => {
  const rows = [
    { id: "a", intake: "ACCEPTED", priority: 10, createdAt: "2026-11-01T00:00:00.000Z" },
    { id: "b", intake: "ACCEPTED", priority: 20, createdAt: "2026-11-02T00:00:00.000Z" },
    { id: "c", intake: "PROPOSED", priority: 1, createdAt: "2026-10-01T00:00:00.000Z" },
    { id: "d", intake: "ACCEPTED", priority: null, createdAt: "2026-11-05T00:00:00.000Z" },
    { id: "e", intake: "ACCEPTED", priority: 10, createdAt: "2026-11-03T00:00:00.000Z" },
  ];
  assert.deepEqual([...rows].sort(compareDiscoveryRows).map((r) => r.id), ["c", "b", "e", "a", "d"]);
});

test("AC9 — ô Số mới: trống = không đổi; chữ / chỉ dấu cách = lỗi; số âm, thập phân kiểu Việt được nhận", () => {
  assert.equal(readCheckInNumber(""), null);
  assert.equal(readCheckInNumber("abc"), "invalid");
  assert.equal(readCheckInNumber("   "), "invalid");
  assert.equal(readCheckInNumber("80"), 80);
  assert.equal(readCheckInNumber(" 1.500 "), 1500);
  assert.equal(readCheckInNumber("12,5"), 12.5);
  assert.equal(readCheckInNumber("-3"), -3);
  assert.equal(readCheckInNumber("1,234"), "invalid", "quá 2 số lẻ");
  assert.equal(readCheckInNumber("10.000.000.000.000"), 1e13);
  assert.equal(readCheckInNumber("10.000.000.000.001"), "invalid", "quá trần khối Mục tiêu");
});

test("Server — số mới: tối đa 2 số lẻ, |số| ≤ 1e13 (cùng mức khối Mục tiêu)", () => {
  assert.equal(isValidCheckInValue(80), true);
  assert.equal(isValidCheckInValue(-12.5), true);
  assert.equal(isValidCheckInValue(0.01), true);
  assert.equal(isValidCheckInValue(1.234), false);
  assert.equal(isValidCheckInValue(CHECK_IN_NUMBER_MAX), true);
  assert.equal(isValidCheckInValue(-CHECK_IN_NUMBER_MAX - 1), false);
  assert.equal(isValidCheckInValue(Number.NaN), false);
  assert.equal(isValidCheckInValue(Infinity), false);
  const plan = planCheckInTargets(TARGETS, [{ targetId: "t1", value: 1.239 }]);
  assert.equal(plan.ok, false);
});

test("EXC-1828 — ô Trạng thái chỉ tiêu: 'Chưa chọn' đầu tiên rồi đúng 6 trạng thái của Key Result, nhãn tiếng Việt", () => {
  assert.deepEqual(
    TARGET_STATUS_OPTIONS.map((o) => o.label),
    ["Chưa chọn", "Đúng tiến độ", "Có rủi ro", "Chệch tiến độ", "Hoàn thành", "Tạm dừng", "Đã huỷ"],
  );
  assert.equal(toCheckInStatus(TARGET_STATUS_UNSET), null);
  assert.equal(toCheckInStatus(null), null);
  assert.equal(toCheckInStatus("PENDING"), null);
  assert.equal(toCheckInStatus("AT_RISK"), "AT_RISK");
});
