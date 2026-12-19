import "server-only";
import type { Prisma } from "@prisma/client";
import { ActionError } from "@/lib/action-error";
import { activeBlockedMessage } from "@/lib/crm/customer-info-model";
import { profileStatusTransitionMissing, type ProfileStatusTransition } from "@/lib/crm/customer-active-check";

// Hàm kiểm DUY NHẤT khi đổi trạng thái hồ sơ khách (OGS-59, spec mục 5 + 9): mọi đường đổi trạng thái (form hồ sơ, sửa nhanh
// ở danh sách, popup Sửa thông tin, API / action cho agent — đều đi qua createCustomer / updateCustomer trong
// src/actions/crm.ts) gọi hàm này TRONG transaction ghi khách. Sheet / nhập file không đổi trạng thái (khách mới nhận trạng
// thái mặc định — không bao giờ là Active, xem defaultProfileStatusId). Khách xác nhận báo giá (OGS-176) thử chuyển Active bằng CÙNG luật
// (profileStatusTransitionMissing — customer-active-check.ts) nhưng không ném lỗi: thiếu thì khách giữ trạng thái cũ.

export type { ProfileStatusTransition } from "@/lib/crm/customer-active-check";

/** Chuyển sang Active mà thiếu pháp nhân / PIC / đầu mối chính còn hiệu lực (và không có lý do) → ActionError liệt kê trường thiếu. */
export async function assertProfileStatusTransition(tx: Prisma.TransactionClient, t: ProfileStatusTransition): Promise<void> {
  const missing = await profileStatusTransitionMissing(tx, t);
  if (missing.length > 0) throw new ActionError(activeBlockedMessage(missing));
}
