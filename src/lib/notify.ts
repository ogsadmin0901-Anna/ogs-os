import "server-only";
import { z } from "zod";
import { db } from "@/lib/db";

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

/** Ghi 1 thông báo. Input sai dạng → Error (lỗi lập trình của server, không phải lỗi người dùng). */
export async function createNotification(input: NotificationInput) {
  const parsed = notificationSchema.safeParse(input);
  if (!parsed.success) throw new Error(`createNotification: dữ liệu không hợp lệ (${parsed.error.issues[0]?.path.join(".")})`);
  const { userId, type, title, message, link } = parsed.data;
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
  const recent = await db.notification.findFirst({
    where: { userId, type, title, read: false, message: { startsWith: merge.prefix }, createdAt: { gte: new Date(Date.now() - merge.withinMs) } },
    orderBy: { createdAt: "desc" },
    select: { id: true },
  });
  if (!recent) return db.notification.create({ data: { userId, type, title, message, link: link ?? null } });
  return db.notification.update({ where: { id: recent.id }, data: { message, link: link ?? null, createdAt: new Date() } });
}
