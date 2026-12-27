import "server-only";
import type { Prisma, SpaceType } from "@prisma/client";
import { db } from "@/lib/db";
import { notificationLinkOutsideSpacesWhere, workItemOutsideSpacesWhere } from "@/lib/rbac/project-gate-model";
import { notificationWorkItemWhereFor } from "@/lib/notifications/notification-access";
import { chunkIds, combineItemFilters, notificationItemsInWhere } from "@/lib/notifications/notification-model";

// Lọc thông báo lúc ĐỌC — MỘT hàm dùng chung cho chuông, trang /notifications, API /api/v1/notifications, cột Việc của tôi, popup
// realtime và mọi số chưa đọc (nên số chưa đọc chỉ đếm thông báo còn hiện). Lọc lúc đọc nên cả thông báo cũ lẫn mới đều theo quyền
// hiện tại: mất quyền → ẩn; có lại quyền → hiện.
//  - OGS-146: người thiếu quyền "Xem Dự án & Công việc" không thấy thông báo trỏ vào space loại Dự án. Bot / Admin: blocked = [].
//  - OGS-180: thông báo về việc trong dự án Riêng tư chỉ hiện cho người xem được dự án; việc trong space HR & FIN chỉ cho thành viên
//    space (Admin: mọi việc). Luật: src/lib/notifications/notification-model.ts (itemVisibleWhere).
//  - OGS-291: luật theo việc (space bị chặn + itemVisibleWhere + phạm vi xem V6.3) chạy 1 lần trên các việc gắn với thông báo của
//    chính người đọc, rồi lọc thông báo theo danh sách id. Trước đây ghép thẳng "workItem: { is: … }" vào câu đọc thông báo: PostgreSQL
//    có thể chạy lại câu con trên toàn bảng work_item cho TỪNG thông báo → danh sách (đọc mọi thông báo, cả đã đọc) rất chậm dù số chưa
//    đọc (ít dòng) vẫn ra — trang Thông báo đứng ở khung xám.

/** Số id mỗi lô khi hỏi work_item (dưới giới hạn tham số của PostgreSQL). */
const ITEM_ID_CHUNK = 5000;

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

/**
 * Điều kiện Prisma: thông báo người đọc `reader` được thấy ({} = mọi thông báo). Ghép bằng `AND: [await visibleNotificationWhere(…)]`
 * và LUÔN kèm `userId: reader.id` (danh sách việc được xem chỉ tính trên thông báo của chính người đọc).
 */
export async function visibleNotificationWhere(reader: NotificationReader): Promise<Prisma.NotificationWhereInput> {
  const [spaceIds, itemWhere] = await Promise.all([blockedSpaceIds(reader.blockedSpaceTypes), notificationWorkItemWhereFor(reader.id, reader.role)]);
  const linkWhere = notificationLinkOutsideSpacesWhere(spaceIds);
  const itemFilter = combineItemFilters([workItemOutsideSpacesWhere(spaceIds), itemWhere]);
  if (!itemFilter) return linkWhere;
  return { AND: [linkWhere, notificationItemsInWhere(await visibleItemIdsOf(reader.id, itemFilter))] };
}

/** Id các việc (gắn với thông báo của `userId`) thoả `itemFilter`. Chỉ đọc việc trong thông báo của chính người này. */
async function visibleItemIdsOf(userId: string, itemFilter: Prisma.WorkItemWhereInput): Promise<string[]> {
  const groups = await db.notification.groupBy({ by: ["workItemId"], where: { userId, workItemId: { not: null } } });
  const ids = groups.map((g) => g.workItemId).filter((id): id is string => !!id);
  if (ids.length === 0) return [];
  const lots = await Promise.all(
    chunkIds(ids, ITEM_ID_CHUNK).map((lot) => db.workItem.findMany({ where: { AND: [{ id: { in: lot } }, itemFilter] }, select: { id: true } })),
  );
  return lots.flat().map((row) => row.id);
}
