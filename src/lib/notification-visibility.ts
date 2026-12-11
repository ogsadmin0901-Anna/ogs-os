import "server-only";
import type { Prisma, SpaceType } from "@prisma/client";
import { db } from "@/lib/db";
import { notificationOutsideSpacesWhere } from "@/lib/rbac/project-gate-model";

// OGS-146: người thiếu quyền "Xem Dự án & Công việc" không thấy thông báo trỏ vào space loại Dự án (chuông, số chưa đọc, cột Việc của
// tôi, popup realtime) — lọc lúc ĐỌC nên cả thông báo cũ lẫn mới đều ẩn; bật quyền lại là thấy. Bot / Admin không bị chặn (blocked = []).

/** Id các space loại bị chặn ([] khi không chặn gì — không truy vấn). */
export async function blockedSpaceIds(blocked: readonly SpaceType[]): Promise<string[]> {
  if (blocked.length === 0) return [];
  const rows = await db.space.findMany({ where: { type: { in: [...blocked] } }, select: { id: true } });
  return rows.map((row) => row.id);
}

/** Điều kiện Prisma: thông báo người có danh sách loại space bị chặn `blocked` được thấy ({} = mọi thông báo). */
export async function visibleNotificationWhere(blocked: readonly SpaceType[]): Promise<Prisma.NotificationWhereInput> {
  return notificationOutsideSpacesWhere(await blockedSpaceIds(blocked));
}
