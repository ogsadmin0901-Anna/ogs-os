// Tab của hồ sơ khách (URL ?tab=) — OGS-210 (Mockup V6.3): Tổng quan · Thông tin & Đầu mối · Danh mục việc (+ Vận hành thương mại khi đủ
// quyền); "Danh sách" là link riêng. Danh sách tab, parse URL, link cũ: src/lib/crm/customer-profile-model.ts.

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

/** id đầu thẻ khách (OGS-142) — dải tên dính khi cuộn (customer-sticky-title.tsx) theo dõi phần tử này. */
export const CUSTOMER_CARD_HEADER_ID = "customer-card-header";
export const customerTabId = (key: CustomerProfileTab) => `customer-tab-${key}`;
