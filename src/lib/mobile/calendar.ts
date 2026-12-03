import "server-only";
import { db } from "@/lib/db";
import { calendarRangeSchema } from "@/lib/validations/time-block";
import { accessibleSpaceIds, requireCalendarAccess } from "@/lib/time-block-access";
import { loadCalendarRange } from "@/lib/time-block-queries";
import { MobileApiError } from "@/lib/mobile/api";
import { rangeSpaceIds, toMobileCalendar, type MobileCalendarRange } from "@/lib/mobile/calendar-model";

// GET /api/mobile/v1/calendar (EXC-1467) — lịch của CHÍNH người giữ token (không nhận userId / person): cùng dữ liệu + kiểm quyền
// với getCalendarRange của Web (loadCalendarRange). Chỉ đọc.

/** from / to (YYYY-MM-DD giờ VN, tính cả 2 đầu, ≤ 42 ngày) → 400 khi sai. */
function parseRange(searchParams: URLSearchParams): { from: string; to: string } {
  const parsed = calendarRangeSchema.safeParse({ from: searchParams.get("from") ?? "", to: searchParams.get("to") ?? "" });
  if (!parsed.success) {
    throw new MobileApiError(400, parsed.error.issues[0]?.message ?? "Khoảng ngày không hợp lệ", "invalid_range");
  }
  return { from: parsed.data.from, to: parsed.data.to };
}

export async function listMyCalendar(searchParams: URLSearchParams): Promise<MobileCalendarRange> {
  const { from, to } = parseRange(searchParams);
  const access = await requireCalendarAccess();
  const range = await loadCalendarRange(access, access.actorId, from, to);
  const ids = rangeSpaceIds(range);
  const accessible = ids.length ? await accessibleSpaceIds(access) : new Set<string>();
  const visibleIds = accessible === null ? ids : ids.filter((id) => accessible.has(id));
  const spaces = visibleIds.length
    ? await db.space.findMany({ where: { id: { in: visibleIds } }, select: { id: true, name: true } })
    : [];
  return toMobileCalendar(range, access.actorId, new Map(spaces.map((space) => [space.id, space.name])));
}
