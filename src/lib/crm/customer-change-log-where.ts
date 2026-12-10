import type { Prisma } from "@prisma/client";
import { BILLING_FIELDS } from "@/lib/crm/customer-info-model";

/** OGS-93: dòng lịch sử của các trường đã bỏ khỏi giao diện (Mã cũ) — log trong DB giữ nguyên, chỉ không hiện. */
export const HIDDEN_CHANGE_FIELDS = ["legacyCode"] as const;

/**
 * Điều kiện đọc lịch sử thay đổi của 1 khách (OGS-59): người không có quyền "Xem thông tin hoá đơn khách" không thấy dòng
 * đổi MST / tên xuất hoá đơn / địa chỉ thanh toán (giá trị cũ / mới nằm trong dòng lịch sử). OGS-93: không ai thấy dòng
 * "Mã cũ: A → B".
 */
export function changeLogWhere(customerId: string, canViewBilling: boolean): Prisma.CustomerChangeLogWhereInput {
  const hidden: string[] = canViewBilling ? [...HIDDEN_CHANGE_FIELDS] : [...HIDDEN_CHANGE_FIELDS, ...BILLING_FIELDS];
  return { customerId, field: { notIn: hidden } };
}
