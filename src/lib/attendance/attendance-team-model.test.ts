import { test } from "node:test";
import assert from "node:assert/strict";
import {
  dayDetailsOf,
  dayLogOf,
  dayStatsOf,
  managerGapOf,
  periodRangeOf,
  validManagerUserId,
  vnDateLabel,
  type ManagerFacts,
} from "@/lib/attendance/attendance-team-model";
import { vnInstantOf } from "@/lib/attendance/attendance-correction-model";

// OGS-423 — luật thuần tab 7: quản lý trực tiếp hợp lệ + chi tiết chuyên cần theo ngày.

const okUser = { id: "u-mgr", accountStatus: "ACTIVE", locked: false, role: "USER", username: "an.nguyen" };
const mgr = (over: Partial<ManagerFacts> = {}, user: Partial<typeof okUser> | null = {}): ManagerFacts => ({
  employeeStatus: "ACTIVE",
  user: user === null ? null : { ...okUser, ...user },
  ...over,
});

test("AC1 (D6): quản lý trực tiếp hợp lệ = hồ sơ chưa nghỉ việc, có tài khoản đang hoạt động, chưa khoá, không phải bot", () => {
  assert.equal(managerGapOf(null), "none");
  assert.equal(managerGapOf(undefined), "none");
  assert.equal(managerGapOf(mgr()), null);
  assert.equal(managerGapOf(mgr({ employeeStatus: "PROBATION" })), null, "thử việc vẫn duyệt được");
  assert.equal(managerGapOf(mgr({ employeeStatus: "RESIGNED" })), "resigned");
  assert.equal(managerGapOf(mgr({}, null)), "no_account");
  assert.equal(managerGapOf(mgr({}, { locked: true })), "locked");
  assert.equal(managerGapOf(mgr({}, { accountStatus: "INACTIVE" })), "locked");
  assert.equal(managerGapOf(mgr({}, { role: "SYSTEM" })), "bot");
  assert.equal(validManagerUserId(mgr()), "u-mgr");
  assert.equal(validManagerUserId(mgr({ employeeStatus: "RESIGNED" })), null);
  assert.equal(validManagerUserId(null), null);
});

const settings = { workWeekdays: [1, 2, 3, 4, 5], shiftStartMin: 480, graceMinutes: 5, shiftEndMin: 1080 };
const at = (ymd: string, hh: number, mm: number) => vnInstantOf(ymd, hh * 60 + mm);

test("AC4: chi tiết ngày — vào trễ, về sớm, quên bấm ra ca, chưa chấm công (không coi là nghỉ), ngày tương lai", () => {
  // 2027-01: 01 thứ Sáu (lễ), 02–03 cuối tuần, 04 thứ Hai, 05 thứ Ba, 06 thứ Tư (hôm nay).
  const logs = [
    { date: "2027-01-04", checkInAt: at("2027-01-04", 8, 20), checkOutAt: at("2027-01-04", 17, 30) },
    { date: "2027-01-05", checkInAt: at("2027-01-05", 7, 55), checkOutAt: null },
    { date: "2027-01-02", checkInAt: at("2027-01-02", 9, 0), checkOutAt: at("2027-01-02", 11, 0) },
  ];
  const days = dayDetailsOf({ period: "2027-01", logs, settings, holidays: new Set(["2027-01-01"]), todayYmd: "2027-01-06" });
  assert.equal(days.length, 31);
  const d = (ymd: string) => days.find((x) => x.date === ymd)!;
  assert.equal(d("2027-01-01").kind, "holiday");
  assert.equal(d("2027-01-01").unmarked, false, "ngày lễ không tính Chưa chấm công");
  assert.equal(d("2027-01-02").kind, "weekend");
  assert.equal(d("2027-01-02").late, true, "vào trễ tính mọi ngày có giờ vào (như thẻ Vào trễ hiện có)");
  assert.equal(d("2027-01-02").early, false, "về sớm chỉ tính ngày làm việc");
  assert.equal(d("2027-01-03").unmarked, false);
  assert.deepEqual([d("2027-01-04").late, d("2027-01-04").early, d("2027-01-04").missing_out], [true, true, false]);
  assert.equal(d("2027-01-04").check_in_at, at("2027-01-04", 8, 20).toISOString());
  assert.deepEqual([d("2027-01-05").late, d("2027-01-05").missing_out], [false, true]);
  assert.equal(d("2027-01-06").unmarked, false, "hôm nay chưa hết ngày → chưa tính");
  assert.equal(d("2027-01-07").future, true);
  assert.equal(d("2027-01-07").unmarked, false);
  assert.deepEqual(dayStatsOf(days), { late: 2, early: 1, missing_out: 1, unmarked: 0, anomalies: 4 });
});

test("AC4: ngày làm việc đã qua không có dòng chấm → Chưa chấm công; ngoài thời gian làm việc của nhân viên thì không tính", () => {
  const all = dayDetailsOf({ period: "2027-01", logs: [], settings, holidays: new Set(), todayYmd: "2027-01-13" });
  // Ngày làm việc trước 13/01: 01, 04–08, 11, 12 = 8 ngày.
  assert.equal(dayStatsOf(all).unmarked, 8);
  const joined = dayDetailsOf({ period: "2027-01", logs: [], settings, holidays: new Set(), todayYmd: "2027-01-13", activeFrom: "2027-01-11" });
  assert.equal(dayStatsOf(joined).unmarked, 2);
  assert.equal(joined.find((x) => x.date === "2027-01-04")!.inactive, true);
  const left = dayDetailsOf({ period: "2027-01", logs: [], settings, holidays: new Set(), todayYmd: "2027-01-13", activeTo: "2027-01-04" });
  assert.equal(dayStatsOf(left).unmarked, 2);
  // Giờ ra ca 18:00 (AC5): ra đúng 18:00 không phải về sớm.
  const onTime = dayDetailsOf({
    period: "2027-01",
    logs: [{ date: "2027-01-04", checkInAt: at("2027-01-04", 8, 0), checkOutAt: at("2027-01-04", 18, 0) }],
    settings,
    holidays: new Set(),
    todayYmd: "2027-01-05",
  });
  assert.equal(onTime.find((x) => x.date === "2027-01-04")!.early, false);
});

test("dayLogOf / kỳ dữ liệu HR Master (AC7)", () => {
  const r = { workDate: new Date("2027-01-04T00:00:00Z"), checkInAt: at("2027-01-04", 8, 0), checkOutAt: null };
  assert.equal(dayLogOf(r).date, "2027-01-04");
  assert.deepEqual(periodRangeOf("2027-02"), { from: "2027-02-01", to: "2027-02-28" });
  assert.deepEqual(periodRangeOf("2028-02"), { from: "2028-02-01", to: "2028-02-29" });
  assert.deepEqual(periodRangeOf("2026-12"), { from: "2026-12-01", to: "2026-12-31" });
  assert.equal(vnDateLabel("2027-01-04"), "04/01/2027");
});
