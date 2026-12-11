import "server-only";
import type { Prisma } from "@prisma/client";
import { ActionError } from "@/lib/action-error";
import { activeBlockedMessage, missingForActive, needsActiveCheck } from "@/lib/crm/customer-info-model";

// Hàm kiểm DUY NHẤT khi đổi trạng thái hồ sơ khách (OGS-59, spec mục 5 + 9): mọi đường đổi trạng thái (form hồ sơ, sửa nhanh
// ở danh sách, popup Sửa thông tin, API / action cho agent — đều đi qua createCustomer / updateCustomer trong
// src/actions/crm.ts) gọi hàm này TRONG transaction ghi khách. Sheet / nhập file không đổi trạng thái (khách mới nhận trạng
// thái mặc định — không bao giờ là Active, xem defaultProfileStatusId).

export interface ProfileStatusTransition {
  /** null = tạo khách mới. */
  customerId: string | null;
  /** Tên trạng thái hiện tại / mới (null = chưa có). */
  currentStatusName: string | null;
  nextStatusName: string | null;
  /** Giá trị SAU khi lưu (đã gộp thay đổi cùng lần lưu). */
  legalEntity: string | null | undefined;
  ownerId: string | null | undefined;
  contactUnknownReason: string | null | undefined;
  /** Tạo mới (customerId = null): có gửi kèm đầu mối chính cùng lần lưu không (OGS-128, form Thêm khách). */
  newPrimaryContact?: boolean;
}

/** Chuyển sang Active mà thiếu pháp nhân / PIC / đầu mối chính còn hiệu lực (và không có lý do) → ActionError liệt kê trường thiếu. */
export async function assertProfileStatusTransition(tx: Prisma.TransactionClient, t: ProfileStatusTransition): Promise<void> {
  if (!needsActiveCheck(t.currentStatusName, t.nextStatusName)) return;
  const hasActivePrimaryContact = t.customerId
    ? (await tx.crmCustomerContact.count({ where: { customerId: t.customerId, isPrimary: true, isActive: true } })) > 0
    : t.newPrimaryContact === true;
  const missing = missingForActive({
    legalEntity: t.legalEntity,
    ownerId: t.ownerId,
    contactUnknownReason: t.contactUnknownReason,
    hasActivePrimaryContact,
  });
  if (missing.length > 0) throw new ActionError(activeBlockedMessage(missing));
}
