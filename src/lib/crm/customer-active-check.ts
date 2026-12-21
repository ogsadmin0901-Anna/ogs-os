import type { Prisma } from "@prisma/client";
import { missingForActive, needsActiveCheck } from "@/lib/crm/customer-info-model";

// Luật chuyển khách sang Active (OGS-59) — phần đọc DB, KHÔNG ném lỗi, không "server-only" (kho báo giá OGS-176 và test DB gọi được).
// OGS-169: hàm ghi trạng thái chung (planCustomerStatus / setCustomerStatus — customer-status-db.ts) dùng customerActiveMissing để kiểm
// khi vào ACTIVE và ném câu báo chặn; khách xác nhận báo giá (tryActivateCustomer — quote-store.ts) dùng cùng hàm để lấy danh sách thiếu.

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

export type CustomerActiveInput = Pick<ProfileStatusTransition, "customerId" | "legalEntity" | "ownerId" | "contactUnknownReason" | "newPrimaryContact">;

/** Tên các thứ còn thiếu để khách ở Active (pháp nhân / PIC / đầu mối chính còn hiệu lực hoặc lý do chưa xác định đầu mối). Rỗng = đủ. */
export async function customerActiveMissing(tx: Prisma.TransactionClient, t: CustomerActiveInput): Promise<string[]> {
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

/** Tên các thứ còn thiếu khi chuyển sang Active theo TÊN trạng thái hồ sơ cũ (rỗng = đủ, hoặc không phải chuyển sang Active). */
export async function profileStatusTransitionMissing(tx: Prisma.TransactionClient, t: ProfileStatusTransition): Promise<string[]> {
  if (!needsActiveCheck(t.currentStatusName, t.nextStatusName)) return [];
  return customerActiveMissing(tx, t);
}
