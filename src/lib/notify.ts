import "server-only";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { db, dbUnscoped } from "@/lib/db";
import { workItemIdsInLink } from "@/lib/private-work-model";
import { userTaskParts, type UserTaskParts } from "@/lib/work-item-task-code";
import { findSpaceCodes, partsForRecipient, rewriteSpaceCodes } from "@/lib/notifications/notice-code-model";
import { queueNotificationWebPush } from "@/lib/push/web-push";
import { isGroupEnabledFor, recipientViewer, viewerSeesItem, viewerSeesItems } from "@/lib/notifications/notification-access";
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
// OGS-331: chữ KEY-số (OGS-310, CRM-12…) trong tiêu đề / nội dung đổi sang TASK-#### của đúng việc đó (việc con "TASK-<cha> › <tên>",
//  không có mã TASK → tên việc) — chỉ khi tìm ra việc, không đổi trong link (notice-code-model.ts). Ngữ cảnh "Tên space · mã" chỉ dùng TASK.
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

/** 1 mã KEY-số đã tra ra: phần hiện cho người dùng + việc (work item; việc con → việc cha) để kiểm người nhận có xem được không. */
interface FoundCode {
  parts: UserTaskParts;
  workItemId: string;
  /** Riêng tư mà người nhận không phải người tạo (việc hoặc việc cha của nó) — như aboutHiddenPrivateWork. */
  privateOwners: (string | null)[];
}

const PRIVATE_SELECT = { isPrivate: true, reporterId: true, parent: { select: { isPrivate: true, reporterId: true } } } as const;

function privateOwnersOf(row: { isPrivate: boolean; reporterId: string | null; parent: { isPrivate: boolean; reporterId: string | null } | null }) {
  return [row, row.parent].flatMap((r) => (r && r.isPrivate ? [r.reporterId] : []));
}

/**
 * Tra các mã KEY-số trong chữ: work item trước, không có thì subtask cùng space (như resolveTaskRef). Dùng `db` (lọc việc Riêng tư như
 * code thường); không tìm ra thì để nguyên chữ. Quyền của NGƯỜI NHẬN kiểm sau (userFacingText).
 */
async function lookupSpaceCodes(texts: readonly string[]): Promise<Map<string, FoundCode>> {
  const byKey = new Map<string, Set<number>>();
  for (const hit of texts.flatMap(findSpaceCodes)) {
    const nums = byKey.get(hit.key) ?? new Set<number>();
    nums.add(hit.number);
    byKey.set(hit.key, nums);
  }
  const found = new Map<string, FoundCode>();
  if (byKey.size === 0) return found;
  const pairs = [...byKey].map(([key, nums]) => ({ key, numbers: [...nums] }));
  const items = await db.workItem.findMany({
    where: { OR: pairs.map((p) => ({ space: { key: p.key }, taskNumber: { in: p.numbers } })) },
    select: { id: true, taskNumber: true, taskCode: true, title: true, space: { select: { key: true } }, ...PRIVATE_SELECT },
  });
  for (const i of items) {
    if (i.space && i.taskNumber != null) {
      found.set(`${i.space.key}-${i.taskNumber}`, { parts: userTaskParts(i), workItemId: i.id, privateOwners: privateOwnersOf(i) });
    }
  }
  const missing = pairs.map((p) => ({ key: p.key, numbers: p.numbers.filter((n) => !found.has(`${p.key}-${n}`)) })).filter((p) => p.numbers.length > 0);
  if (missing.length === 0) return found;
  const subs = await db.subtask.findMany({
    where: { OR: missing.map((p) => ({ taskNumber: { in: p.numbers }, workItem: { space: { key: p.key } } })) },
    select: { taskNumber: true, title: true, workItem: { select: { id: true, taskCode: true, title: true, space: { select: { key: true } }, ...PRIVATE_SELECT } } },
  });
  for (const s of subs) {
    const key = s.workItem.space?.key;
    if (key && s.taskNumber != null) {
      found.set(`${key}-${s.taskNumber}`, { parts: userTaskParts(s.workItem, s), workItemId: s.workItem.id, privateOwners: privateOwnersOf(s.workItem) });
    }
  }
  return found;
}

/**
 * Tiêu đề / nội dung với mã KEY-số đã đổi sang mã người dùng thấy (giữ giới hạn độ dài của cột). Người nhận không xem được việc
 * (space HR & FIN, dự án / việc Riêng tư) → không chèn tên việc: chỉ mã TASK, không có mã TASK thì để nguyên (partsForRecipient).
 */
async function userFacingText(userId: string, title: string, message: string): Promise<{ title: string; message: string }> {
  const found = await lookupSpaceCodes([title, message]);
  if (found.size === 0) return { title, message };
  const viewer = await recipientViewer(userId);
  const visibleIds = viewer ? await viewerSeesItems(viewer, [...new Set([...found.values()].map((f) => f.workItemId))]) : new Set<string>();
  const shown = new Map<string, UserTaskParts>();
  for (const [code, f] of found) {
    const visible = visibleIds.has(f.workItemId) && f.privateOwners.every((owner) => owner === userId);
    const parts = partsForRecipient(f.parts, visible);
    if (parts) shown.set(code, parts);
  }
  if (shown.size === 0) return { title, message };
  return { title: rewriteSpaceCodes(title, shown).slice(0, 255), message: rewriteSpaceCodes(message, shown).slice(0, 5000) };
}

export type PreparedNotification = Prisma.NotificationUncheckedCreateInput & { userId: string; type: string; title: string };

/**
 * Dựng dòng thông báo sẽ ghi, hoặc null = không gửi (nhóm bị tắt / người nhận không còn / không xem được việc). Input sai dạng → Error
 * (lỗi lập trình của server). Dùng khi nơi gọi tự ghi trong giao dịch của mình (vd nhắc hạn); còn lại dùng createNotification.
 */
export async function prepareNotification(input: NotificationInput): Promise<PreparedNotification | null> {
  const parsed = notificationSchema.safeParse(input);
  if (!parsed.success) throw new Error(`createNotification: dữ liệu không hợp lệ (${parsed.error.issues[0]?.path.join(".")})`);
  const { userId, type } = parsed.data;
  const link = parsed.data.link ?? null;
  const category = parsed.data.group ?? notificationGroupOf(type);
  if (!(await isGroupEnabledFor(userId, category))) return null;
  const { title, message } = await userFacingText(userId, parsed.data.title, parsed.data.message);

  let context = parsed.data.context || null;
  let workItemId: string | null = null;
  const refId = parsed.data.workItemId ?? workItemIdFromLink(link);
  if (await aboutHiddenPrivateWork(userId, link, refId)) return null;
  if (refId) {
    const item = await db.workItem.findUnique({
      where: { id: refId },
      select: { id: true, taskCode: true, space: { select: { name: true } } },
    });
    if (item) {
      const viewer = await recipientViewer(userId);
      if (!viewer || !(await viewerSeesItem(viewer, item.id))) return null;
      workItemId = item.id;
      context ??= notificationContext(item.space?.name, item.taskCode);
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
