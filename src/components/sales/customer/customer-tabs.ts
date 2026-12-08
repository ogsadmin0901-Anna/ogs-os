// Tab bên phải của thẻ khách hàng (URL ?tab=). "overview" = Dòng thời gian (mặc định, giữ key cũ).
// ?tab=info (bản cũ) → Dòng thời gian + mở khối "Thông tin khách hàng" ở cột trái.

export const CUSTOMER_TABS = [
  { key: "overview", label: "Dòng thời gian" },
  { key: "deals", label: "Deal" },
  // OGS-61: dự án + task gắn khách (bảng nối, gắn được khác space) — customer-linked-work-panel.tsx.
  { key: "work", label: "Dự án & Việc" },
  { key: "activities", label: "Hoạt động" },
  { key: "comments", label: "Bình luận" },
  { key: "history", label: "Lịch sử thay đổi" },
] as const;

export type CustomerTab = (typeof CUSTOMER_TABS)[number]["key"];

export function parseCustomerTab(raw: string | string[] | undefined): CustomerTab {
  const v = Array.isArray(raw) ? raw[0] : raw;
  return CUSTOMER_TABS.some((t) => t.key === v) ? (v as CustomerTab) : "overview";
}

export function customerTabHref(base: string, tab: CustomerTab): string {
  return tab === "overview" ? base : `${base}?tab=${tab}`;
}

/** Chế độ khung soạn trên dòng thời gian (?compose=). */
export type ComposerMode = "comment" | "activity" | "todo";

export function parseComposerMode(raw: string | string[] | undefined): ComposerMode | null {
  const v = Array.isArray(raw) ? raw[0] : raw;
  return v === "comment" || v === "activity" || v === "todo" ? v : null;
}

/** id vùng nội dung tab + id từng tab (aria-controls / aria-labelledby). */
export const CUSTOMER_TABPANEL_ID = "customer-tabpanel";
export const customerTabId = (key: CustomerTab) => `customer-tab-${key}`;
