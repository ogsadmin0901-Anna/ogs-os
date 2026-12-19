import "server-only";
import type { Prisma, SpaceType } from "@prisma/client";
import { db } from "@/lib/db";
import { notificationOutsideSpacesWhere } from "@/lib/rbac/project-gate-model";
import { notificationItemWhereFor } from "@/lib/notifications/notification-access";

// Lọc thông báo lúc ĐỌC — MỘT hàm dùng chung cho chuông, trang /notifications, API /api/v1/notifications, cột Việc của tôi, popup
// realtime và mọi số chưa đọc (nên số chưa đọc chỉ đếm thông báo còn hiện). Lọc lúc đọc nên cả thông báo cũ lẫn mới đều theo quyền
// hiện tại: mất quyền → ẩn; có lại quyền → hiện.
//  - OGS-146: người thiếu quyền "Xem Dự án & Công việc" không thấy thông báo trỏ vào space loại Dự án. Bot / Admin: blocked = [].
//  - OGS-180: thông báo về việc trong dự án Riêng tư chỉ hiện cho người xem được dự án; việc trong space HR & FIN chỉ cho thành viên
//    space (Admin: mọi việc). Luật: src/lib/notifications/notification-model.ts (itemVisibleWhere).

/** Id các space loại bị chặn ([] khi không chặn gì — không truy vấn). */
export async function blockedSpaceIds(blocked: readonly SpaceType[]): Promise<string[]> {
  if (blocked.length === 0) return [];
  const rows = await db.space.findMany({ where: { type: { in: [...blocked] } }, select: { id: true } });
  return rows.map((row) => row.id);
}

/** Người đọc thông báo (lấy từ session.user). */
export interface NotificationReader {
  id: string;
  role?: string | null;
  blockedSpaceTypes: readonly SpaceType[];
}

/** Điều kiện Prisma: thông báo người đọc `reader` được thấy ({} = mọi thông báo). Ghép bằng `AND: [await visibleNotificationWhere(…)]`. */
export async function visibleNotificationWhere(reader: NotificationReader): Promise<Prisma.NotificationWhereInput> {
  const [spaceIds, itemWhere] = await Promise.all([blockedSpaceIds(reader.blockedSpaceTypes), notificationItemWhereFor(reader.id, reader.role)]);
  return { AND: [notificationOutsideSpacesWhere(spaceIds), itemWhere] };
}
