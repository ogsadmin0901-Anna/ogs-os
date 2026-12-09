// Tab của hồ sơ khách (URL ?tab=) — OGS-58: Tổng quan · Thông tin & Đầu mối · Deal · Dự án & Việc · Hoạt động
// (+ Hợp đồng & Thanh toán khi có quyền Finance). Danh sách, parse URL, link cũ: src/lib/crm/customer-profile-model.ts.

export {
  CUSTOMER_PROFILE_TABS as CUSTOMER_TABS,
  customerProfileHref,
  parseCustomerProfileView,
  visibleCustomerProfileTabs,
  type CustomerProfileTab as CustomerTab,
} from "@/lib/crm/customer-profile-model";

import { customerProfileHref, type CustomerProfileTab } from "@/lib/crm/customer-profile-model";

export function customerTabHref(base: string, tab: CustomerProfileTab): string {
  return customerProfileHref(base, tab);
}

/** Chế độ khung soạn trên dòng thời gian (?compose=). */
export type ComposerMode = "comment" | "activity" | "todo";

export function parseComposerMode(raw: string | string[] | undefined): ComposerMode | null {
  const v = Array.isArray(raw) ? raw[0] : raw;
  return v === "comment" || v === "activity" || v === "todo" ? v : null;
}

/** id vùng nội dung tab + id từng tab (aria-controls / aria-labelledby). */
export const CUSTOMER_TABPANEL_ID = "customer-tabpanel";
export const customerTabId = (key: CustomerProfileTab) => `customer-tab-${key}`;
