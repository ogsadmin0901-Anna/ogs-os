import type { CommerceOpsType } from "@/lib/commerce/commerce-catalog";
import type { CommerceMsgKey } from "@/lib/commerce/commerce-i18n";

// Bố cục ô riêng của từng tab (OGS-80 mục 6.1) — form tạo / sửa và ngăn chi tiết đọc chung. THUẦN.
// Danh sách (saleCalendar, evidenceLinks) vẽ riêng — không nằm ở đây.

export type OpsFieldKind = "text" | "url" | "textarea" | "money" | "decimal" | "currency" | "tri";

export interface OpsFieldSpec {
  key: string;
  label: CommerceMsgKey;
  kind: OpsFieldKind;
  required?: boolean;
  placeholder?: CommerceMsgKey;
  /** Ô rộng 2 cột (chữ dài). */
  wide?: boolean;
}

export const OPS_FIELDS: Readonly<Record<CommerceOpsType, readonly OpsFieldSpec[]>> = {
  ECOMMERCE: [
    { key: "platform", label: "field.platform", kind: "text", required: true },
    { key: "shopName", label: "field.shopName", kind: "text", required: true },
    { key: "targetNmv", label: "field.targetNmv", kind: "money" },
    { key: "targetOrders", label: "field.targetOrders", kind: "money" },
    { key: "stockOk", label: "field.stockOk", kind: "tri" },
    { key: "voucherApproved", label: "field.voucherApproved", kind: "tri" },
    { key: "skuList", label: "field.skuList", kind: "textarea", wide: true },
    { key: "checkNotes", label: "field.checkNotes", kind: "textarea", wide: true },
  ],
  SOCIAL_DTC: [
    { key: "websiteUrl", label: "field.websiteUrl", kind: "url", placeholder: "ph.url", wide: true },
    { key: "budget", label: "field.budget", kind: "money" },
    { key: "attributionWindow", label: "field.attributionWindow", kind: "text", placeholder: "ph.attributionWindow" },
    { key: "trafficChannels", label: "field.trafficChannels", kind: "textarea", wide: true },
    { key: "contentPlan", label: "field.contentPlan", kind: "textarea", wide: true },
    { key: "trackingEvents", label: "field.trackingEvents", kind: "textarea", wide: true },
    { key: "funnelKpi", label: "field.funnelKpi", kind: "textarea", wide: true },
  ],
  CROSS_BORDER: [
    { key: "market", label: "field.market", kind: "text", required: true },
    { key: "platform", label: "field.platform", kind: "text" },
    { key: "sellPrice", label: "field.sellPrice", kind: "decimal" },
    { key: "currency", label: "field.currency", kind: "currency", placeholder: "ph.currency" },
    { key: "fxRateToVnd", label: "field.fxRateToVnd", kind: "decimal" },
    { key: "landedCostVnd", label: "field.landedCostVnd", kind: "money" },
    { key: "platformFeePct", label: "field.platformFeePct", kind: "decimal" },
    { key: "skuList", label: "field.skuList", kind: "textarea", wide: true },
    { key: "fulfillment", label: "field.fulfillment", kind: "textarea", wide: true },
    { key: "distributionTerms", label: "field.distributionTerms", kind: "textarea", wide: true },
    { key: "documents", label: "field.documents", kind: "textarea", wide: true },
  ],
};
