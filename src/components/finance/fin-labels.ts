import { useTranslations } from "next-intl";
import { BILLING_FREQUENCY_CODE, CONTRACT_STATUS_CODE, REVENUE_RECOGNITION_CODE, REVENUE_TYPES, isOneOf } from "@/lib/finance/finance-catalog";

// Không đánh dấu "use client": dùng được cả ở component máy chủ (tab Tài chính của khách) lẫn trình duyệt (OGS-73).

/** Tên hiển thị của giá trị danh mục Finance lưu bằng chữ tiếng Việt (Contract Status, Billing Frequency, Revenue Recognition). */
export interface FinValueLabels {
  contractStatus: (v: string) => string;
  billingFrequency: (v: string) => string;
  revenueRecognition: (v: string) => string;
  /** OGS-182: Loại doanh thu (mã REVENUE / DEPOSIT / COLLECTION_3388). */
  revenueType: (v: string) => string;
}

export function useFinValueLabels(): FinValueLabels {
  const tStatus = useTranslations("common.finContractStatus");
  const tBilling = useTranslations("common.finBillingFrequency");
  const tRevenue = useTranslations("common.finRevenueRecognition");
  const tRevenueType = useTranslations("common.finRevenueType");
  const by = (codes: Record<string, string>, t: (k: string) => string) => (v: string) => (codes[v] ? t(codes[v]) : v);
  return {
    contractStatus: by(CONTRACT_STATUS_CODE, tStatus),
    billingFrequency: by(BILLING_FREQUENCY_CODE, tBilling),
    revenueRecognition: by(REVENUE_RECOGNITION_CODE, tRevenue),
    revenueType: (v: string) => (isOneOf(REVENUE_TYPES, v) ? tRevenueType(v) : v),
  };
}

