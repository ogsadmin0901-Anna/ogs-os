import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { manageableSpaceIds } from "@/lib/projects/project-access";
import {
  DEFAULT_SETTINGS,
  groupEnabled,
  isMutableGroup,
  itemVisibleWhere,
  notificationItemWhere,
  type NotificationGroup,
  type NotificationSettingsRow,
  type NotificationViewer,
  type SettingsPatch,
} from "@/lib/notifications/notification-model";

// Phần cần db của thông báo V6.3 (OGS-180): người xem / người nhận (vai trò + space quản lý), lọc quyền theo việc, cài đặt theo nhóm.
// Luật thuần: notification-model.ts.

/** Người xem từ vai trò đã biết (không đọc lại user). Admin không cần danh sách space quản lý. */
export async function notificationViewerFor(userId: string, role: string | null | undefined): Promise<NotificationViewer> {
  const isAdmin = role === "ADMIN";
  const isBot = role === "SYSTEM";
  return { userId, isAdmin, isBot, managedSpaceIds: isAdmin ? [] : await manageableSpaceIds(userId) };
}

/** Người nhận (đọc vai trò từ db). User không còn / bị khoá → null (không gửi). */
export async function recipientViewer(userId: string): Promise<NotificationViewer | null> {
  const user = await db.user.findUnique({ where: { id: userId }, select: { role: true, locked: true } });
  if (!user || user.locked) return null;
  return notificationViewerFor(userId, user.role);
}

/** Điều kiện Prisma trên notification: chỉ thông báo về việc người này còn xem được (dự án Riêng tư, HR & FIN). */
export async function notificationItemWhereFor(userId: string, role: string | null | undefined): Promise<Prisma.NotificationWhereInput> {
  if (role === "ADMIN") return {};
  return notificationItemWhere(await notificationViewerFor(userId, role));
}

/** Người nhận còn xem được việc `workItemId` (luật lọc lúc gửi — cùng điều kiện với lúc đọc). */
export async function viewerSeesItem(viewer: NotificationViewer, workItemId: string): Promise<boolean> {
  const count = await db.workItem.count({ where: { AND: [{ id: workItemId }, itemVisibleWhere(viewer)] } });
  return count > 0;
}

// ---------- Cài đặt theo người ----------

const SETTINGS_SELECT = { assign: true, due: true, chat: true, updatedAt: true } satisfies Prisma.NotificationSettingSelect;

/** Cài đặt của người (chưa có dòng → null = bật hết). */
export async function loadNotificationSettings(userId: string): Promise<NotificationSettingsRow | null> {
  return db.notificationSetting.findUnique({ where: { userId }, select: SETTINGS_SELECT });
}

/** Người này có nhận nhóm `group` không (approve / system luôn nhận — không đọc db). */
export async function isGroupEnabledFor(userId: string, group: NotificationGroup): Promise<boolean> {
  if (!isMutableGroup(group)) return true;
  return groupEnabled(await loadNotificationSettings(userId), group);
}

/** Lưu thay đổi cài đặt (tạo dòng nếu chưa có — cột không gửi giữ mặc định bật). */
export async function saveNotificationSettings(userId: string, patch: SettingsPatch): Promise<NotificationSettingsRow> {
  return db.notificationSetting.upsert({
    where: { userId },
    create: { userId, assign: patch.assign ?? DEFAULT_SETTINGS.assign, due: patch.due ?? DEFAULT_SETTINGS.due, chat: patch.chat ?? DEFAULT_SETTINGS.chat },
    update: patch,
    select: SETTINGS_SELECT,
  });
}
