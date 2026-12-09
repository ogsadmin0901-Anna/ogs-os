import type { Prisma } from "@prisma/client";
import { BILLING_FIELDS } from "@/lib/crm/customer-info-model";

/**
 * Điều kiện đọc lịch sử thay đổi của 1 khách (OGS-59): người không có quyền "Xem thông tin hoá đơn khách" không thấy dòng
 * đổi MST / tên xuất hoá đơn / địa chỉ thanh toán (giá trị cũ / mới nằm trong dòng lịch sử).
 */
export function changeLogWhere(customerId: string, canViewBilling: boolean): Prisma.CustomerChangeLogWhereInput {
  return canViewBilling ? { customerId } : { customerId, field: { notIn: [...BILLING_FIELDS] } };
}
