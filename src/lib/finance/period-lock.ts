import type { Prisma } from "@prisma/client";
import { ActionError } from "@/lib/action-error";
import { vnParts } from "@/lib/vn-time";

// Khóa kỳ Finance theo tháng (OGS-69 FIN-02). Kỳ = "YYYY-MM"; đã chốt = có dòng fin_period_lock; mở lại = xoá dòng.
// OGS-85: mỗi lần chốt / mở ghi 1 dòng fin_period_lock_log (chỉ thêm); mở khóa bắt buộc lý do (normalizeUnlockReason).
// Chặn thêm / sửa / xoá Hóa đơn (issueDate), Khoản chi (date), BNK (date), Chặng thu (date) khi ngày CŨ hoặc ngày MỚI nằm trong
// tháng đã chốt. Hợp đồng không bị khóa. Kiểm TRONG giao dịch ghi:
//  - lệnh ghi lấy khoá tư vấn dùng chung (pg_advisory_xact_lock_shared), chốt / mở kỳ lấy khoá riêng (pg_advisory_xact_lock) cùng
//    số → chốt kỳ đợi các lệnh ghi đang chạy xong, lệnh ghi bắt đầu sau khi chốt thấy dòng khoá. Khoá tự nhả khi giao dịch kết thúc.
// Phần thuần (monthKeyOf, recentMonths, periodLockedMessage…) có test: period-lock.test.ts.

/** Số khoá tư vấn chung của khóa kỳ Finance (bigint tuỳ chọn, chỉ cần không trùng chỗ khác). */
export const FIN_PERIOD_ADVISORY_KEY = 690_069;

const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;

/** Ngày (UTC-midnight của ngày lịch) → "YYYY-MM". */
export function monthKeyOf(date: Date): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function isMonthKey(value: unknown): value is string {
  return typeof value === "string" && MONTH_RE.test(value);
}

/** "2027-01" → "01/2027". */
export function monthLabel(key: string): string {
  const [y, m] = key.split("-");
  return `${m}/${y}`;
}

export function periodLockedMessage(key: string): string {
  return `Kỳ ${monthLabel(key)} đã chốt`;
}

/** Các tháng cần kiểm của 1 lần ghi (ngày cũ + ngày mới, bỏ trống / trùng), xếp tăng dần. */
export function monthsToCheck(dates: readonly (Date | null | undefined)[]): string[] {
  return [...new Set(dates.filter((d): d is Date => d instanceof Date).map(monthKeyOf))].sort();
}

/** Tháng đầu tiên đã chốt trong `months` (theo thứ tự tăng dần); null = không tháng nào. */
export function firstLockedMonth(months: readonly string[], locked: ReadonlySet<string>): string | null {
  return months.find((m) => locked.has(m)) ?? null;
}

/** `n` tháng gần nhất tính đến tháng hiện tại (giờ VN), mới nhất trước. */
export function recentMonths(now: Date, n = 12): string[] {
  const p = vnParts(now);
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    const idx = p.year * 12 + (p.month - 1) - i;
    out.push(`${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, "0")}`);
  }
  return out;
}

/** Lý do mở khóa tối đa (ký tự). */
export const UNLOCK_REASON_MAX = 1000;

/**
 * Lý do mở khóa kỳ (OGS-85): bỏ khoảng trắng 2 đầu. Rỗng / chỉ khoảng trắng / không phải chữ / dài quá UNLOCK_REASON_MAX → null
 * (báo lỗi, kỳ KHÔNG được mở).
 */
export function normalizeUnlockReason(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const v = value.trim();
  return v.length > 0 && v.length <= UNLOCK_REASON_MAX ? v : null;
}

export const PERIOD_LOG_ACTIONS = ["LOCK", "UNLOCK"] as const;
export type PeriodLogAction = (typeof PERIOD_LOG_ACTIONS)[number];

type LockTx = Pick<Prisma.TransactionClient, "$executeRaw" | "finPeriodLock">;

/**
 * Chặn khi 1 trong các ngày (cũ / mới) nằm trong tháng đã chốt — ném ActionError "Kỳ MM/YYYY đã chốt".
 * Gọi TRONG giao dịch ghi, trước lệnh ghi.
 */
export async function assertPeriodsOpen(tx: LockTx, dates: readonly (Date | null | undefined)[]): Promise<void> {
  const months = monthsToCheck(dates);
  if (months.length === 0) return;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(${FIN_PERIOD_ADVISORY_KEY}::bigint)`;
  const rows = await tx.finPeriodLock.findMany({ where: { month: { in: months } }, select: { month: true } });
  const hit = firstLockedMonth(months, new Set(rows.map((r) => r.month)));
  if (hit) throw new ActionError(periodLockedMessage(hit));
}

/** Khoá riêng cho chốt / mở kỳ — đợi các lệnh ghi Finance đang chạy xong. Gọi TRONG giao dịch chốt / mở. */
export async function takePeriodLockExclusive(tx: Pick<Prisma.TransactionClient, "$executeRaw">): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(${FIN_PERIOD_ADVISORY_KEY}::bigint)`;
}
