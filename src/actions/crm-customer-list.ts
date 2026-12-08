"use server";

import { getCustomers } from "@/actions/crm";
import { getCustomerListMetrics, type CustomerListMetrics } from "@/actions/crm-customer-metrics";
import { getCustomerListFieldValues } from "@/actions/custom-fields";
import { ActionError } from "@/lib/action-error";

// Dữ liệu đổi theo thời gian của danh sách Khách hàng (OGS-63): khách, chỉ số deal, giá trị trường tuỳ chỉnh. Trang dựng lần đầu ở
// máy chủ; nút Làm mới / Thử lại gọi lại action này ở client → mất mạng thì danh sách giữ số cũ + cờ "Số liệu cũ" (useSeededSync).

export type CustomerListRow = Awaited<ReturnType<typeof getCustomers>>[number];

export interface CustomerListSnapshot {
  customers: CustomerListRow[];
  fieldData: Awaited<ReturnType<typeof getCustomerListFieldValues>>;
  /** null = chỉ số deal tải lỗi (lỗi máy chủ / CSDL) — danh sách vẫn hiện, gắn cờ cho phần chỉ số thay vì lặng lẽ ẩn cột. */
  metrics: CustomerListMetrics | null;
}

/** Space không phải CRM / người xem không phải thành viên → không có chỉ số (ẩn cột Deal mở như trước). */
const NO_METRICS: CustomerListMetrics = { salesVisible: false, byCustomer: {} };

async function loadMetrics(spaceId: string): Promise<CustomerListMetrics | null> {
  try {
    return await getCustomerListMetrics(spaceId);
  } catch (err) {
    // ActionError = máy chủ từ chối (không phải space CRM / không phải thành viên) → không có cột, không phải lỗi.
    if (err instanceof ActionError) return NO_METRICS;
    console.error("[crm] getCustomerListMetrics lỗi", err);
    return null;
  }
}

export async function getCustomerListSnapshot(spaceId: string): Promise<CustomerListSnapshot> {
  const [customers, fieldData, metrics] = await Promise.all([getCustomers(spaceId), getCustomerListFieldValues(spaceId), loadMetrics(spaceId)]);
  return { customers, fieldData, metrics };
}
