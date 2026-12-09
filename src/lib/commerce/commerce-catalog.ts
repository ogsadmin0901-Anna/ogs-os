import type { CommerceMsgKey } from "@/lib/commerce/commerce-i18n";
import { CROSS_BORDER_OPS_V1, ECOMMERCE_OPS_V1, SOCIAL_DTC_OPS_V1 } from "@/lib/process-templates/seed-data";

// Danh mục Commerce Operations (OGS-80). THUẦN. Tab trên URL (?tab=ecommerce|social|crossborder) — trang /commerce.
// Mỗi tab = 1 loại hồ sơ (CommerceOpsRecord.type) + 1 mẫu checklist trong thư viện OGS-67 (seed-data.ts).

export const COMMERCE_TAB_KEYS = ["ecommerce", "social", "crossborder"] as const;
export type CommerceTab = (typeof COMMERCE_TAB_KEYS)[number];

export const COMMERCE_OPS_TYPES = ["ECOMMERCE", "SOCIAL_DTC", "CROSS_BORDER"] as const;
export type CommerceOpsType = (typeof COMMERCE_OPS_TYPES)[number];

export const TAB_TYPE: Readonly<Record<CommerceTab, CommerceOpsType>> = {
  ecommerce: "ECOMMERCE",
  social: "SOCIAL_DTC",
  crossborder: "CROSS_BORDER",
};

export const TYPE_TAB: Readonly<Record<CommerceOpsType, CommerceTab>> = {
  ECOMMERCE: "ecommerce",
  SOCIAL_DTC: "social",
  CROSS_BORDER: "crossborder",
};

export const COMMERCE_TABS: readonly { key: CommerceTab; labelKey: CommerceMsgKey }[] = [
  { key: "ecommerce", labelKey: "tab.ecommerce" },
  { key: "social", labelKey: "tab.social" },
  { key: "crossborder", labelKey: "tab.crossborder" },
];

/** ?tab= lạ / trống → tab đầu (E-commerce). */
export function parseCommerceTab(raw: string | string[] | undefined): CommerceTab {
  const v = Array.isArray(raw) ? raw[0] : raw;
  return (COMMERCE_TAB_KEYS as readonly string[]).includes(v ?? "") ? (v as CommerceTab) : "ecommerce";
}

/** Tên mẫu checklist của từng loại — nút "Áp checklist" chọn sẵn mẫu này (phiên bản mới nhất) trong hộp thoại OGS-67. */
export const COMMERCE_TEMPLATE_NAME: Readonly<Record<CommerceOpsType, string>> = {
  ECOMMERCE: ECOMMERCE_OPS_V1.name,
  SOCIAL_DTC: SOCIAL_DTC_OPS_V1.name,
  CROSS_BORDER: CROSS_BORDER_OPS_V1.name,
};

/** Trạng thái tự đánh dấu (tồn kho đủ / voucher đã duyệt). */
export const TRI_STATES = ["YES", "NO", "UNCHECKED"] as const;
export type TriState = (typeof TRI_STATES)[number];

// ---------- Tab của trang /commerce (OGS-80 + OGS-81) ----------
// 3 tab hồ sơ vận hành (CommerceTab — OGS-80) + Media Ads, Livestream (OGS-81). Tab lạ / trống → E-commerce.

export const COMMERCE_PAGE_TAB_KEYS = [...COMMERCE_TAB_KEYS, "ads", "live"] as const;
export type CommercePageTab = (typeof COMMERCE_PAGE_TAB_KEYS)[number];

export const COMMERCE_PAGE_TABS: readonly { key: CommercePageTab; labelKey: CommerceMsgKey }[] = [
  ...COMMERCE_TABS,
  { key: "ads", labelKey: "tab.ads" },
  { key: "live", labelKey: "tab.live" },
];

export function parseCommercePageTab(raw: string | string[] | undefined): CommercePageTab {
  const v = Array.isArray(raw) ? raw[0] : raw;
  return (COMMERCE_PAGE_TAB_KEYS as readonly string[]).includes(v ?? "") ? (v as CommercePageTab) : "ecommerce";
}

/** Tab hồ sơ vận hành (OGS-80) — không phải Ads / Livestream. */
export function isOpsTab(tab: CommercePageTab): tab is CommerceTab {
  return (COMMERCE_TAB_KEYS as readonly string[]).includes(tab);
}

// ---------- Log thay đổi (OGS-81) ----------

export const CHANGE_ENTITY_TYPES = ["ADS_CAMPAIGN", "ADS_METRIC", "LIVE_SESSION"] as const;
export type ChangeEntityType = (typeof CHANGE_ENTITY_TYPES)[number];

export const CHANGE_ACTIONS = ["CREATE", "UPDATE", "STATUS", "IMPORT"] as const;
export type ChangeAction = (typeof CHANGE_ACTIONS)[number];

export const METRIC_SOURCES = ["MANUAL", "CSV"] as const;
export type MetricSource = (typeof METRIC_SOURCES)[number];
