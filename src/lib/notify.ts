import "server-only";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { db, dbUnscoped } from "@/lib/db";
import { workItemIdsInLink } from "@/lib/private-work-model";
import { displayCode, legacyCode } from "@/lib/work-item-task-code";
import { queueNotificationWebPush } from "@/lib/push/web-push";
import { isGroupEnabledFor, recipientViewer, viewerSeesItem } from "@/lib/notifications/notification-access";
import {
  NOTIFICATION_GROUPS,
  notificationContext,
  notificationGroupOf,
  workItemIdFromLink,
} from "@/lib/notifications/notification-model";

// Tạo thông báo in-app cho 1 người. Server-only, KHÔNG "use server": hàm này không kiểm quyền người gọi,
// nên không bao giờ được thành endpoint. Chỉ server action / helper server gọi, SAU khi đã tự kiểm quyền.
// Không nhận id / read / createdAt hay quan hệ lồng nhau từ input.
//
// OGS-180 (thông báo V6.3) — MỌI thông báo đi qua prepareNotification:
//  - nhóm (approve | assign | due | chat | system): truyền `group`, không truyền thì suy từ loại chi tiết `type`;
//  - người nhận tắt nhóm (assign / due / chat) ở Hồ sơ → không tạo;
//  - thông báo về 1 việc (truyền `workItemId`, hoặc link dạng /spaces/<space>/work-items/<id>): người nhận không còn xem được việc
//    (dự án Riêng tư, space HR & FIN) → không tạo; tự điền `context` "Tên space · mã việc" nếu nơi gọi không truyền.
// OGS-266: ghi xong thì xếp lịch đẩy Web Push lên điện thoại (chỉ loại giao việc / hạn / duyệt / yêu cầu sửa / góp ý — lib/push/web-push.ts).
//  Nơi gọi prepareNotification rồi tự ghi (vd nhắc hạn) phải tự gọi queueNotificationWebPush sau khi ghi.

/** Link nội bộ: đường dẫn tương đối bắt đầu bằng "/" (không phải "//host" hay "/\host" — chặn chuyển hướng ra ngoài). */
const INTERNAL_LINK = /^\/(?![/\\])/;

const notificationSchema = z.object({
  userId: z.string().min(1).max(30),
  type: z.string().trim().min(1).max(50),
  title: z.string().trim().min(1).max(255),
  message: z.string().max(5000),
  link: z.string().max(500).regex(INTERNAL_LINK).nullish(),
  group: z.enum(NOTIFICATION_GROUPS).optional(),
  context: z.string().trim().max(255).nullish(),
  workItemId: z.string().min(1).max(30).nullish(),
});

export type NotificationInput = z.input<typeof notificationSchema>;

/**
 * OGS-175: thông báo trỏ tới việc Riêng tư (hoặc việc con của nó) mà người nhận không phải người tạo → không ghi (người đó không được
 * biết việc tồn tại). Thông báo cũ thì ẩn lúc đọc (src/lib/db.ts).
 */
async function aboutHiddenPrivateWork(userId: string, link: string | null | undefined, workItemId?: string | null): Promise<boolean> {
  const ids = [...new Set([...workItemIdsInLink(link), ...(workItemId ? [workItemId] : [])])];
  if (ids.length === 0) return false;
  const rows = await dbUnscoped.workItem.findMany({
    where: { id: { in: ids } },
    select: { isPrivate: true, reporterId: true, parent: { select: { isPrivate: true, reporterId: true } } },
  });
  const hidden = (r: { isPrivate: boolean; reporterId: string | null } | null) => !!r && r.isPrivate && r.reporterId !== userId;
  return rows.some((row) => hidden(row) || hidden(row.parent));
}

export type PreparedNotification = Prisma.NotificationUncheckedCreateInput & { userId: string; type: string; title: string };

/**
 * Dựng dòng thông báo sẽ ghi, hoặc null = không gửi (nhóm bị tắt / người nhận không còn / không xem được việc). Input sai dạng → Error
 * (lỗi lập trình của server). Dùng khi nơi gọi tự ghi trong giao dịch của mình (vd nhắc hạn); còn lại dùng createNotification.
 */
export async function prepareNotification(input: NotificationInput): Promise<PreparedNotification | null> {
  const parsed = notificationSchema.safeParse(input);
  if (!parsed.success) throw new Error(`createNotification: dữ liệu không hợp lệ (${parsed.error.issues[0]?.path.join(".")})`);
  const { userId, type, title, message } = parsed.data;
  const link = parsed.data.link ?? null;
  const category = parsed.data.group ?? notificationGroupOf(type);
  if (!(await isGroupEnabledFor(userId, category))) return null;

  let context = parsed.data.context || null;
  let workItemId: string | null = null;
  const refId = parsed.data.workItemId ?? workItemIdFromLink(link);
  if (await aboutHiddenPrivateWork(userId, link, refId)) return null;
  if (refId) {
    const item = await db.workItem.findUnique({
      where: { id: refId },
      select: { id: true, taskCode: true, taskNumber: true, space: { select: { name: true, key: true } } },
    });
    if (item) {
      const viewer = await recipientViewer(userId);
      if (!viewer || !(await viewerSeesItem(viewer, item.id))) return null;
      workItemId = item.id;
      context ??= notificationContext(item.space?.name, displayCode(item, legacyCode(item.space?.key, item.taskNumber)));
    }
  }
  return { userId, type, category, title, message, link, context, workItemId };
}

/** Ghi 1 thông báo (null = không gửi — xem prepareNotification). */
export async function createNotification(input: NotificationInput) {
  const data = await prepareNotification(input);
  if (!data) return null;
  const created = await db.notification.create({ data });
  queueNotificationWebPush([created]);
  return created;
}

/** Ghi nhiều thông báo (mỗi dòng qua cùng luật lọc). Trả số dòng đã ghi. */
export async function createNotifications(inputs: readonly NotificationInput[]): Promise<number> {
  const rows: PreparedNotification[] = [];
  for (const input of inputs) {
    const data = await prepareNotification(input);
    if (data) rows.push(data);
  }
  if (rows.length === 0) return 0;
  const { count } = await db.notification.createMany({ data: rows });
  queueNotificationWebPush(rows);
  return count;
}

/**
 * Như createNotification nhưng GỘP thông báo lặp lại (owner 2026-10-30: kéo / dời 1 sự kiện nhiều lần → "thông báo hoài"):
 * đã có thông báo CHƯA ĐỌC của cùng người nhận, cùng loại + tiêu đề, câu bắt đầu bằng `prefix` (vd "An đã dời “Họp”"),
 * tạo trong `withinMs` → cập nhật dòng đó (câu mới, link mới, đưa lên đầu) thay vì thêm dòng.
 */
export async function createOrMergeNotification(input: NotificationInput, merge: { prefix: string; withinMs: number }) {
  const data = await prepareNotification(input);
  if (!data) return null;
  const recent = await db.notification.findFirst({
    where: {
      userId: data.userId,
      type: data.type,
      title: data.title,
      read: false,
      message: { startsWith: merge.prefix },
      createdAt: { gte: new Date(Date.now() - merge.withinMs) },
    },
    orderBy: { createdAt: "desc" },
    select: { id: true },
  });
  const saved = recent
    ? await db.notification.update({
        where: { id: recent.id },
        data: { message: data.message, link: data.link, context: data.context, workItemId: data.workItemId, createdAt: new Date() },
      })
    : await db.notification.create({ data });
  queueNotificationWebPush([saved]);
  return saved;
}
