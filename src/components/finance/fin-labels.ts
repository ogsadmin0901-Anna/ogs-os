import { useTranslations } from "next-intl";
import { BILLING_FREQUENCY_CODE, CONTRACT_STATUS_CODE, PAYMENT_METHODS, REVENUE_RECOGNITION_CODE, REVENUE_TYPES, isOneOf } from "@/lib/finance/finance-catalog";
import { PROJECT_ENDED_STATUS } from "@/lib/projects/client-project-model";

/** Status HĐ: 8 chữ của hợp đồng + "Đã kết thúc" của dự án (OGS-212 — Status HĐ của PRJ hiện chung chỗ với Status hợp đồng). */
const STATUS_CODES: Record<string, string> = { ...CONTRACT_STATUS_CODE, [PROJECT_ENDED_STATUS]: "ENDED" };

// Không đánh dấu "use client": dùng được cả ở component máy chủ (tab Tài chính của khách) lẫn trình duyệt (OGS-73).

/** Tên hiển thị của giá trị danh mục Finance lưu bằng chữ tiếng Việt (Contract Status, Billing Frequency, Revenue Recognition). */
export interface FinValueLabels {
  contractStatus: (v: string) => string;
  billingFrequency: (v: string) => string;
  revenueRecognition: (v: string) => string;
  /** OGS-182: Loại doanh thu (mã REVENUE / DEPOSIT / COLLECTION_3388). */
  revenueType: (v: string) => string;
  /** OGS-203: Hình thức thu (TRANSFER / OFFSET / ACCEPTANCE_DEDUCTION / DEPOSIT). */
  paymentMethod: (v: string) => string;
}

export function useFinValueLabels(): FinValueLabels {
  const tStatus = useTranslations("common.finContractStatus");
  const tBilling = useTranslations("common.finBillingFrequency");
  const tRevenue = useTranslations("common.finRevenueRecognition");
  const tRevenueType = useTranslations("common.finRevenueType");
  const tPaymentMethod = useTranslations("common.finPaymentMethod");
  const by = (codes: Record<string, string>, t: (k: string) => string) => (v: string) => (codes[v] ? t(codes[v]) : v);
  return {
    contractStatus: by(STATUS_CODES, tStatus),
    billingFrequency: by(BILLING_FREQUENCY_CODE, tBilling),
    revenueRecognition: by(REVENUE_RECOGNITION_CODE, tRevenue),
    revenueType: (v: string) => (isOneOf(REVENUE_TYPES, v) ? tRevenueType(v) : v),
    paymentMethod: (v: string) => (isOneOf(PAYMENT_METHODS, v) ? tPaymentMethod(v) : v),
  };
}

