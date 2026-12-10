import { test } from "node:test";
import assert from "node:assert/strict";
import {
  checkedInText,
  checkInDenial,
  checkInOpensAt,
  groupShiftsByDay,
  isInCheckInWindow,
  liveShiftListRange,
  liveShiftPhase,
  LIVE_SHIFT_NEEDS_WORK,
  normalizeCheckInNote,
  resolveLiveShiftFlag,
  shiftTimeText,
} from "./live-shift-model";

// Ca 19:00–22:00 giờ VN ngày 09/12/2026 (= 12:00–15:00 UTC).
const shift = { startAt: new Date("2026-12-09T12:00:00Z"), endAt: new Date("2026-12-09T15:00:00Z") };
const at = (iso: string) => new Date(iso);

test("khung check-in mở 30 phút trước giờ bắt đầu, đóng lúc hết ca (tính cả 2 đầu)", () => {
  assert.equal(checkInOpensAt(shift.startAt).toISOString(), "2026-12-09T11:30:00.000Z");
  assert.equal(isInCheckInWindow(shift, at("2026-12-09T11:29:59Z")), false);
  assert.equal(isInCheckInWindow(shift, at("2026-12-09T11:30:00Z")), true);
  assert.equal(isInCheckInWindow(shift, at("2026-12-09T13:00:00Z")), true);
  assert.equal(isInCheckInWindow(shift, at("2026-12-09T15:00:00Z")), true);
  assert.equal(isInCheckInWindow(shift, at("2026-12-09T15:00:01Z")), false);
});

test("trạng thái ca: Chưa tới giờ → Có thể check-in → Đã check-in / Hết ca", () => {
  const none = { ...shift, checkedInAt: null };
  assert.equal(liveShiftPhase(none, at("2026-12-09T10:00:00Z")), "upcoming");
  assert.equal(liveShiftPhase(none, at("2026-12-09T11:45:00Z")), "open");
  assert.equal(liveShiftPhase(none, at("2026-12-09T16:00:00Z")), "ended");
  const done = { ...shift, checkedInAt: at("2026-12-09T11:50:00Z") };
  assert.equal(liveShiftPhase(done, at("2026-12-09T16:00:00Z")), "checked-in");
  assert.equal(liveShiftPhase(done, at("2026-12-09T11:55:00Z")), "checked-in");
});

test("server từ chối check-in ngoài khung giờ với câu rõ ràng (giờ VN)", () => {
  assert.equal(checkInDenial(shift, at("2026-12-09T12:30:00Z")), null);
  assert.match(checkInDenial(shift, at("2026-12-09T10:00:00Z")) ?? "", /^Chưa tới giờ check-in — mở từ 18:30 /);
  assert.match(checkInDenial(shift, at("2026-12-08T10:00:00Z")) ?? "", /mở từ 18:30 ngày 9\/12/);
  assert.equal(checkInDenial(shift, at("2026-12-09T15:30:00Z")), "Ca đã kết thúc lúc 22:00 — không check-in được nữa");
});

test("hiển thị giờ ca và giờ check-in theo giờ VN", () => {
  assert.equal(shiftTimeText(shift, "2026-12-09"), "Hôm nay · 19:00–22:00");
  assert.equal(shiftTimeText(shift, "2026-12-08"), "Mai · 19:00–22:00");
  assert.equal(shiftTimeText(shift, "2026-12-07"), "T4 9/12 · 19:00–22:00");
  assert.equal(checkedInText(at("2026-12-09T11:42:30Z")), "Đã check-in lúc 18:42");
});

test("khoảng đọc danh sách: từ 00:00 hôm nay (VN) tới hết 7 ngày tới", () => {
  const { from, to } = liveShiftListRange("2026-12-09");
  assert.equal(from.toISOString(), "2026-12-08T17:00:00.000Z");
  assert.equal(to.toISOString(), "2026-12-16T17:00:00.000Z");
});

test("ghi chú: cắt khoảng trắng, rỗng → null", () => {
  assert.equal(normalizeCheckInNote("  có mặt  "), "có mặt");
  assert.equal(normalizeCheckInNote("   "), null);
  assert.equal(normalizeCheckInNote(undefined), null);
});

test("cờ Ca live chỉ bật khi gắn việc; gỡ việc thì tự tắt", () => {
  assert.deepEqual(resolveLiveShiftFlag(true, false, true), { value: true, error: null });
  assert.deepEqual(resolveLiveShiftFlag(true, false, false), { value: null, error: LIVE_SHIFT_NEEDS_WORK });
  assert.deepEqual(resolveLiveShiftFlag(undefined, true, false), { value: false, error: null });
  assert.deepEqual(resolveLiveShiftFlag(undefined, true, true), { value: true, error: null });
  assert.deepEqual(resolveLiveShiftFlag(false, true, true), { value: false, error: null });
  assert.deepEqual(resolveLiveShiftFlag(undefined, false, false), { value: false, error: null });
});

test("nhóm ca: hôm nay / sắp tới, xếp theo giờ bắt đầu", () => {
  const rows = [
    { id: "c", startAt: "2026-12-10T02:00:00.000Z" },
    { id: "b", startAt: "2026-12-09T12:00:00.000Z" },
    { id: "a", startAt: "2026-12-09T01:00:00.000Z" },
  ];
  const groups = groupShiftsByDay(rows, "2026-12-09");
  assert.deepEqual(groups.today.map((r) => r.id), ["a", "b"]);
  assert.deepEqual(groups.upcoming.map((r) => r.id), ["c"]);
});
