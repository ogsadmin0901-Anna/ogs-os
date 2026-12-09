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
