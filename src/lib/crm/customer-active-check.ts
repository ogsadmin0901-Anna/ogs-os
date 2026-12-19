import type { Prisma } from "@prisma/client";
import { missingForActive, needsActiveCheck } from "@/lib/crm/customer-info-model";

// Luật chuyển trạng thái hồ sơ khách sang Active (OGS-59) — phần đọc DB, KHÔNG ném lỗi, không "server-only" (kho báo giá OGS-176 và test
// DB gọi được). Hàm kiểm duy nhất assertProfileStatusTransition (customer-active-db.ts) gọi hàm này rồi ném câu báo chặn.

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

/** Tên các thứ còn thiếu khi chuyển sang Active (rỗng = đủ, hoặc không phải chuyển sang Active). */
export async function profileStatusTransitionMissing(tx: Prisma.TransactionClient, t: ProfileStatusTransition): Promise<string[]> {
  if (!needsActiveCheck(t.currentStatusName, t.nextStatusName)) return [];
  const hasActivePrimaryContact = t.customerId
    ? (await tx.crmCustomerContact.count({ where: { customerId: t.customerId, isPrimary: true, isActive: true } })) > 0
    : t.newPrimaryContact === true;
  return missingForActive({
    legalEntity: t.legalEntity,
    ownerId: t.ownerId,
    contactUnknownReason: t.contactUnknownReason,
    hasActivePrimaryContact,
  });
}
