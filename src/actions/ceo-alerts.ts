"use server";

import { requireCeoAlertsUser, markCeoAlertSeenFor, saveCeoAlertThresholdsFor, type CeoAlertThresholdState } from "@/lib/ceo/ceo-alerts-server";

// Tab "AI-Powered Management" của Tổng quan CEO (OGS-192) — 2 thao tác ghi của giao diện. Kiểm quyền CEO ở máy chủ TRƯỚC khi đọc / ghi
// (thiếu quyền → ActionError "Bạn không có quyền xem Tổng quan CEO"). Không gửi tin nhắn / thông báo nào. API cùng chức năng:
// /api/v1/ceo-alerts (GET), /api/v1/ceo-alerts/seen (POST), /api/v1/ceo-alerts/thresholds (GET / PUT).

/** Bấm "Đã xem" 1 thẻ cảnh báo (khoá thẻ: "INVOICE_OVERDUE", "LATE_RATE:<id người>"…). */
export async function markCeoAlertSeen(key: unknown): Promise<{ key: string; viewedAt: string }> {
  const session = await requireCeoAlertsUser();
  return markCeoAlertSeenFor(session, key, new Date());
}

/** Lưu 4 ngưỡng cảnh báo { approvalWaitHours, invoiceOverdueDays, cirPercent, lateRatePercent } — số nguyên dương. */
export async function saveCeoAlertThresholds(input: unknown): Promise<CeoAlertThresholdState> {
  const session = await requireCeoAlertsUser();
  return saveCeoAlertThresholdsFor(session, input);
}
