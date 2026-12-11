import "server-only";
import { db } from "@/lib/db";
import type { AuthzSession } from "@/lib/authz";
import type { Ymd } from "@/lib/calendar-time";
import { getCalendarRange } from "@/actions/time-blocks";
import { visibleNotificationWhere } from "@/lib/notification-visibility";
import type { MyWorkNotice, MyWorkSide, MyWorkTodayEvent } from "@/lib/my-work-types";

// Cột phải của tab My Tasks (OGS-56): lịch hôm nay (dữ liệu Calendar sẵn có — getCalendarRange, cùng quyền với tab Lịch) + thông báo
// chưa đọc mới nhất (nguồn của chuông thông báo — bảng notification của chính người xem). Khối nào lỗi → null (UI hiện lỗi riêng khối
// đó, phần còn lại vẫn chạy). "Hạn 7 ngày tới" tính ở client từ chính danh sách việc.

const EVENT_LIMIT = 8;
const NOTICE_LIMIT = 5;

async function loadTodayEvents(today: Ymd): Promise<MyWorkTodayEvent[]> {
  const range = await getCalendarRange({ from: today, to: today });
  return range.blocks
    .slice()
    .sort((a, b) => (a.startAt === b.startAt ? a.endAt.localeCompare(b.endAt) : a.startAt.localeCompare(b.startAt)))
    .slice(0, EVENT_LIMIT)
    .map((block) => ({ id: block.id, title: block.title, startAt: block.startAt, endAt: block.endAt, href: `/calendar?date=${today}` }));
}

async function loadNotices(session: AuthzSession): Promise<MyWorkNotice[]> {
  // OGS-146: bỏ thông báo trỏ vào space loại Dự án khi thiếu quyền "Xem Dự án & Công việc" (như chuông).
  const visible = await visibleNotificationWhere(session.user.blockedSpaceTypes);
  const rows = await db.notification.findMany({
    where: { userId: session.user.id, read: false, AND: [visible] },
    orderBy: { createdAt: "desc" },
    take: NOTICE_LIMIT,
    select: { id: true, title: true, link: true, createdAt: true },
  });
  return rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() }));
}

export async function loadMyWorkSide(session: AuthzSession, today: Ymd): Promise<MyWorkSide> {
  const [events, notices] = await Promise.all([
    loadTodayEvents(today).catch((err: unknown) => {
      console.error("[my-tasks] tải lịch hôm nay thất bại:", err);
      return null;
    }),
    loadNotices(session).catch((err: unknown) => {
      console.error("[my-tasks] tải thông báo thất bại:", err);
      return null;
    }),
  ]);
  return { events, notices };
}
