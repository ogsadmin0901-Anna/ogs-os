// Insight KH (EXC-2291): luật thuần cho form "Gửi phản hồi" loại Insight KH và thẻ "Insight KH" ở trang chi tiết khách.
// Câu chữ theo spec mục 7 / 9. Không đụng DB — server action (src/actions/customer-insights.ts) gọi lại để kiểm.

import { vnParts } from "@/lib/vn-time";

export const INSIGHT_TITLE_MAX = 200;
export const INSIGHT_DESCRIPTION_MAX = 10_000;

export const INSIGHT_NEED_CUSTOMER = "Chọn khách hàng";
export const INSIGHT_NEED_TITLE = "Nhập tên insight";
export const INSIGHT_TITLE_TOO_LONG = `Tên insight tối đa ${INSIGHT_TITLE_MAX} ký tự`;
export const INSIGHT_DESCRIPTION_TOO_LONG = `Mô tả tối đa ${INSIGHT_DESCRIPTION_MAX.toLocaleString("vi-VN")} ký tự`;
export const INSIGHT_DENIED = "Bạn không có quyền với khách này";
export const INSIGHT_CUSTOMER_GONE = "Khách này không còn trong hệ thống (có thể vừa bị xoá) — chọn khách khác rồi gửi lại";
export const INSIGHT_NO_CRM = "Bạn chưa xem được khách ở space CRM nào — nhờ Owner space CRM thêm bạn vào space";
export const INSIGHT_NOT_FOUND_CUSTOMER = "Không tìm thấy khách";
export const INSIGHT_EMPTY = "Chưa có insight nào — thêm từ nút Gửi phản hồi ở góc phải";
export const INSIGHT_LOAD_FAILED = "Không tải được insight, thử lại";
/** Phát trên window khi vừa lưu insight → thẻ Insight KH đang mở đúng khách đó tự nạp lại (detail = customerId). */
export const CUSTOMER_INSIGHT_CREATED_EVENT = "customer-insight-created";

export interface InsightDraft {
  customerId: string;
  title: string;
  description: string | null;
}

export type InsightDraftResult = { ok: true; value: InsightDraft } | { ok: false; error: string };

/** Kiểm + chuẩn hoá dữ liệu form (dùng ở cả form lẫn server): thiếu khách báo trước, rồi tới tên. */
export function normalizeInsightDraft(input: unknown): InsightDraftResult {
  const raw = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const customerId = typeof raw.customerId === "string" ? raw.customerId.trim() : "";
  // id hợp lệ là chuỗi ngắn — chặn cả object kiểu { not: "" } lọt vào where của Prisma.
  if (!customerId || customerId.length > 40) return { ok: false, error: INSIGHT_NEED_CUSTOMER };
  const title = typeof raw.title === "string" ? raw.title.trim() : "";
  if (!title) return { ok: false, error: INSIGHT_NEED_TITLE };
  if (title.length > INSIGHT_TITLE_MAX) return { ok: false, error: INSIGHT_TITLE_TOO_LONG };
  const description = typeof raw.description === "string" ? raw.description.trim() : "";
  if (description.length > INSIGHT_DESCRIPTION_MAX) return { ok: false, error: INSIGHT_DESCRIPTION_TOO_LONG };
  return { ok: true, value: { customerId, title, description: description || null } };
}

export function insightSavedMessage(customerName: string): string {
  return `Đã lưu insight cho khách ${customerName}`;
}

/** Spec mục 7: có từ 2 space CRM trở lên thì ghi tên space cạnh tên khách. */
export function showInsightSpaceName(crmSpaceCount: number): boolean {
  return crmSpaceCount >= 2;
}

/** Ngày tạo dd/mm/yyyy theo giờ VN (server chạy UTC — insight ghi lúc 23h VN vẫn ra đúng ngày VN). */
export function formatInsightDate(value: Date | string): string {
  const d = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return "";
  const p = vnParts(d);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(p.day)}/${pad(p.month)}/${p.year}`;
}
