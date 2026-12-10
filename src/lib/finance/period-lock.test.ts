import { test } from "node:test";
import assert from "node:assert/strict";
import { isActionError, actionErrorMessage } from "@/lib/action-error";
import {
  UNLOCK_REASON_MAX,
  assertPeriodsOpen,
  firstLockedMonth,
  isMonthKey,
  monthKeyOf,
  monthLabel,
  monthsToCheck,
  normalizeUnlockReason,
  periodLockedMessage,
  recentMonths,
} from "./period-lock";

const d = (ymd: string) => new Date(`${ymd}T00:00:00Z`);

test("monthKeyOf / monthLabel / câu báo kỳ đã chốt", () => {
  assert.equal(monthKeyOf(d("2027-01-15")), "2027-01");
  assert.equal(monthKeyOf(d("2026-12-31")), "2026-12");
  assert.equal(monthLabel("2027-01"), "01/2027");
  assert.equal(periodLockedMessage("2027-01"), "Kỳ 01/2027 đã chốt");
});

test("isMonthKey chỉ nhận YYYY-MM hợp lệ", () => {
  assert.equal(isMonthKey("2027-01"), true);
  assert.equal(isMonthKey("2027-12"), true);
  assert.equal(isMonthKey("2027-13"), false);
  assert.equal(isMonthKey("2027-00"), false);
  assert.equal(isMonthKey("2027-1"), false);
  assert.equal(isMonthKey(202701), false);
});

test("monthsToCheck: ngày cũ + ngày mới, bỏ trống / trùng, tăng dần", () => {
  assert.deepEqual(monthsToCheck([d("2027-02-01"), d("2027-01-15")]), ["2027-01", "2027-02"]);
  assert.deepEqual(monthsToCheck([d("2027-01-01"), d("2027-01-31")]), ["2027-01"]);
  assert.deepEqual(monthsToCheck([null, undefined]), []);
  assert.equal(firstLockedMonth(["2026-12", "2027-01"], new Set(["2027-01"])), "2027-01");
  assert.equal(firstLockedMonth(["2026-12"], new Set(["2027-01"])), null);
});

test("recentMonths: 12 tháng gần nhất theo giờ VN, mới nhất trước, qua năm", () => {
  const months = recentMonths(new Date("2027-01-31T18:00:00Z")); // 01:00 ngày 01/02/2027 giờ VN
  assert.equal(months.length, 12);
  assert.equal(months[0], "2027-02");
  assert.equal(months[1], "2027-01");
  assert.equal(months[2], "2026-12");
  assert.equal(months[11], "2026-03");
});

function fakeLockTx(locked: string[]) {
  const calls: string[] = [];
  const tx = {
    async $executeRaw(strings: TemplateStringsArray) {
      calls.push(strings.join("?"));
      return 1;
    },
    finPeriodLock: {
      async findMany({ where }: { where: { month: { in: string[] } } }) {
        return locked.filter((m) => where.month.in.includes(m)).map((month) => ({ month }));
      },
    },
  };
  return { tx: tx as unknown as Parameters<typeof assertPeriodsOpen>[0], calls };
}

test("AC6: sửa khoản chi ngày 15/01/2027 hoặc dời sang ngày đó khi kỳ 01/2027 đã chốt → chặn", async () => {
  const { tx, calls } = fakeLockTx(["2027-01"]);
  // sửa khoản chi đang ở ngày 15/01/2027 (ngày cũ nằm trong kỳ chốt)
  await assert.rejects(assertPeriodsOpen(tx, [d("2027-01-15"), d("2027-02-03")]), (err) => isActionError(err) && actionErrorMessage(err) === "Kỳ 01/2027 đã chốt");
  // dời khoản chi từ tháng 2 sang 15/01/2027 (ngày mới nằm trong kỳ chốt)
  await assert.rejects(assertPeriodsOpen(tx, [d("2027-02-03"), d("2027-01-15")]), /Kỳ 01\/2027 đã chốt/);
  // ngày ngoài kỳ chốt → cho ghi
  await assertPeriodsOpen(tx, [d("2027-02-03"), d("2027-03-01")]);
  assert.ok(calls.every((c) => c.includes("pg_advisory_xact_lock_shared")));
});

test("assertPeriodsOpen: không có ngày → không đụng DB", async () => {
  const { tx, calls } = fakeLockTx(["2027-01"]);
  await assertPeriodsOpen(tx, [null]);
  assert.equal(calls.length, 0);
});

test("normalizeUnlockReason (OGS-85): trống / chỉ khoảng trắng / quá dài / không phải chữ → null; có chữ → bỏ khoảng trắng 2 đầu", () => {
  assert.equal(normalizeUnlockReason(""), null);
  assert.equal(normalizeUnlockReason("   \n\t "), null);
  assert.equal(normalizeUnlockReason(undefined), null);
  assert.equal(normalizeUnlockReason(123), null);
  assert.equal(normalizeUnlockReason("x".repeat(UNLOCK_REASON_MAX + 1)), null);
  assert.equal(normalizeUnlockReason("  Sửa hóa đơn nhập sai  "), "Sửa hóa đơn nhập sai");
});
