import { Prisma, type PrismaClient } from "@prisma/client";
import {
  AttendanceError,
  decideCheckIn,
  decideCheckOut,
  monthBounds,
  workDateOf,
  type YearMonth,
} from "@/lib/attendance/attendance-model";

// Chấm công V6.3 (OGS-194) — đọc / ghi bảng attendance_logs. Nhận db (PrismaClient) qua tham số để dễ thay khi test.
// Chỉ đọc / ghi dòng của `userId` (lấy từ phiên / token ở route — KHÔNG nhận từ client). Giờ = `now` của máy chủ.
// Không có tham số vị trí / IP / thiết bị: route không đọc thân yêu cầu.

type Db = Pick<PrismaClient, "attendanceLog">;

const ROW = { id: true, workDate: true, checkInAt: true, checkOutAt: true } as const;

const isUniqueViolation = (err: unknown) => err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";

/** Dòng hôm nay (giờ VN) của người gọi, hoặc null. */
export function findToday(db: Db, userId: string, now: Date) {
  return db.attendanceLog.findUnique({ where: { userId_workDate: { userId, workDate: workDateOf(now) } }, select: ROW });
}

/**
 * Check IN: tạo dòng hôm nay với giờ IN = `now`. Đã có dòng → AttendanceError("already_checked_in"), giờ IN giữ nguyên.
 * Hai lượt bấm cùng lúc: khoá duy nhất (user_id, work_date) chặn lượt sau → cũng "already_checked_in" (không 500).
 */
export async function checkIn(db: Db, userId: string, now: Date) {
  const decision = decideCheckIn(await findToday(db, userId, now));
  if (!decision.ok) throw new AttendanceError(decision.error);
  try {
    return await db.attendanceLog.create({ data: { userId, workDate: workDateOf(now), checkInAt: now }, select: ROW });
  } catch (err) {
    if (isUniqueViolation(err)) throw new AttendanceError("already_checked_in");
    throw err;
  }
}

/**
 * Check OUT: ghi giờ OUT = `now` cho dòng hôm nay còn trống OUT (1 câu UPDATE có điều kiện — bấm 2 lần cùng lúc chỉ 1 lượt ghi).
 * Không ghi được → đọc lại để báo đúng lỗi: chưa IN → "not_checked_in" (không tạo dòng), đã OUT → "already_checked_out".
 * Chỉ đụng dòng của HÔM NAY: ngày cũ quên OUT giữ trống (không OUT bù sau 0h).
 */
export async function checkOut(db: Db, userId: string, now: Date) {
  const workDate = workDateOf(now);
  const { count } = await db.attendanceLog.updateMany({ where: { userId, workDate, checkOutAt: null }, data: { checkOutAt: now } });
  const row = await findToday(db, userId, now);
  if (count === 1 && row) return row;
  const decision = decideCheckOut(row);
  throw new AttendanceError(decision.ok ? "already_checked_out" : decision.error);
}

/** Dòng của người gọi trong 1 tháng, ngày mới nhất trước. */
export function listMonth(db: Db, userId: string, ym: YearMonth) {
  return db.attendanceLog.findMany({ where: { userId, workDate: monthBounds(ym) }, orderBy: { workDate: "desc" }, select: ROW });
}
