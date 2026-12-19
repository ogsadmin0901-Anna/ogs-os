import "server-only";
import { z } from "zod";
import { db, dbUnscoped } from "@/lib/db";
import { workItemIdsInLink } from "@/lib/private-work-model";

// Tạo thông báo in-app cho 1 người. Server-only, KHÔNG "use server": hàm này không kiểm quyền người gọi,
// nên không bao giờ được thành endpoint. Chỉ server action / helper server gọi, SAU khi đã tự kiểm quyền.
// Chỉ ghi đúng 5 trường dưới đây (không nhận id / read / createdAt hay quan hệ lồng nhau từ input).

/** Link nội bộ: đường dẫn tương đối bắt đầu bằng "/" (không phải "//host" hay "/\host" — chặn chuyển hướng ra ngoài). */
const INTERNAL_LINK = /^\/(?![/\\])/;

const notificationSchema = z.object({
  userId: z.string().min(1).max(30),
  type: z.string().trim().min(1).max(50),
  title: z.string().trim().min(1).max(255),
  message: z.string().max(5000),
  link: z.string().max(500).regex(INTERNAL_LINK).nullish(),
});

export type NotificationInput = z.input<typeof notificationSchema>;

/**
 * OGS-175: thông báo trỏ tới việc Riêng tư (hoặc việc con của nó) mà người nhận không phải người tạo → không ghi (người đó không được
 * biết việc tồn tại). Thông báo cũ thì ẩn lúc đọc (src/lib/db.ts).
 */
async function aboutHiddenPrivateWork(userId: string, link: string | null | undefined): Promise<boolean> {
  const ids = workItemIdsInLink(link);
  if (ids.length === 0) return false;
  const rows = await dbUnscoped.workItem.findMany({
    where: { id: { in: ids } },
    select: { isPrivate: true, reporterId: true, parent: { select: { isPrivate: true, reporterId: true } } },
  });
  const hidden = (r: { isPrivate: boolean; reporterId: string | null } | null) => !!r && r.isPrivate && r.reporterId !== userId;
  return rows.some((row) => hidden(row) || hidden(row.parent));
}

/** Ghi 1 thông báo. Input sai dạng → Error (lỗi lập trình của server, không phải lỗi người dùng). */
export async function createNotification(input: NotificationInput) {
  const parsed = notificationSchema.safeParse(input);
  if (!parsed.success) throw new Error(`createNotification: dữ liệu không hợp lệ (${parsed.error.issues[0]?.path.join(".")})`);
  const { userId, type, title, message, link } = parsed.data;
  if (await aboutHiddenPrivateWork(userId, link)) return null;
  return db.notification.create({ data: { userId, type, title, message, link: link ?? null } });
}

/**
 * Như createNotification nhưng GỘP thông báo lặp lại (owner 2026-10-30: kéo / dời 1 sự kiện nhiều lần → "thông báo hoài"):
 * đã có thông báo CHƯA ĐỌC của cùng người nhận, cùng loại + tiêu đề, câu bắt đầu bằng `prefix` (vd "An đã dời “Họp”"),
 * tạo trong `withinMs` → cập nhật dòng đó (câu mới, link mới, đưa lên đầu) thay vì thêm dòng.
 */
export async function createOrMergeNotification(input: NotificationInput, merge: { prefix: string; withinMs: number }) {
  const parsed = notificationSchema.safeParse(input);
  if (!parsed.success) throw new Error(`createOrMergeNotification: dữ liệu không hợp lệ (${parsed.error.issues[0]?.path.join(".")})`);
  const { userId, type, title, message, link } = parsed.data;
  if (await aboutHiddenPrivateWork(userId, link)) return null;
  const recent = await db.notification.findFirst({
    where: { userId, type, title, read: false, message: { startsWith: merge.prefix }, createdAt: { gte: new Date(Date.now() - merge.withinMs) } },
    orderBy: { createdAt: "desc" },
    select: { id: true },
  });
  if (!recent) return db.notification.create({ data: { userId, type, title, message, link: link ?? null } });
  return db.notification.update({ where: { id: recent.id }, data: { message, link: link ?? null, createdAt: new Date() } });
}
