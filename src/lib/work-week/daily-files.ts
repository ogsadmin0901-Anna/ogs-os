import "server-only";
import { DeleteObjectCommand } from "@aws-sdk/client-s3";
import { ActionError } from "@/lib/action-error";
import type { Ymd } from "@/lib/calendar-time";
import { r2, R2_BUCKET, R2_PUBLIC_URL } from "@/lib/r2";
import { allowedMimeType, DAILY_REPORT_TYPES, displayFileName } from "@/lib/upload-route";
import { dailyAttachmentKey } from "@/lib/work-week/report-rules";
import type { DailyAttachment } from "@/lib/work-week/types";

// File đính kèm báo cáo ngày trên R2 (server-only; KHÔNG "use server" — export ở đây không thành endpoint).

export const DAILY_ATTACHMENT_INVALID = "Tệp đính kèm không hợp lệ — hãy tải lại tệp";

/**
 * Kiểm + chuẩn hoá danh sách file client gửi khi lưu báo cáo của `userId` ngày `date`: URL phải do /api/upload-daily tạo
 * cho đúng người + ngày đó (ngược lại ném ActionError); Content-Type lấy theo đuôi key (không tin client); bỏ trùng URL.
 */
export function normalizeDailyAttachments(userId: string, date: Ymd, input: readonly DailyAttachment[]): DailyAttachment[] {
  const seen = new Set<string>();
  const out: DailyAttachment[] = [];
  for (const file of input) {
    if (seen.has(file.url)) continue;
    const key = dailyAttachmentKey(R2_PUBLIC_URL, userId, date, file.url);
    const mimeType = key ? allowedMimeType(key, DAILY_REPORT_TYPES) : null;
    if (!key || !mimeType) throw new ActionError(DAILY_ATTACHMENT_INVALID);
    seen.add(file.url);
    out.push({ url: file.url, name: displayFileName(file.name), size: Math.max(0, Math.round(file.size)), mimeType });
  }
  return out;
}

/** Xoá (best-effort) object R2 của các file bị bỏ khỏi báo cáo — chỉ key đúng thư mục người + ngày đó; lỗi chỉ ghi log. */
export async function deleteDailyFiles(userId: string, date: Ymd, urls: readonly string[]): Promise<void> {
  await Promise.all(
    urls.map(async (url) => {
      const key = dailyAttachmentKey(R2_PUBLIC_URL, userId, date, url);
      if (!key) return;
      try {
        await r2.send(new DeleteObjectCommand({ Bucket: R2_BUCKET, Key: key }));
      } catch (err) {
        console.error("[daily-report] xoá file R2 thất bại:", key, err);
      }
    }),
  );
}
