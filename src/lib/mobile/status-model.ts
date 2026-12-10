// Trạng thái việc gửi cho Ogs OS App — THUẦN, test: status-model.test.ts (OGS-84).
// - `status`: giữ 3 giá trị cũ để bản app cũ không lỗi. Việc Hủy → DONE (không trông như việc đang mở); Chờ duyệt / Bị chặn → TODO như cũ.
// - `statusDetail`: đủ 6 trạng thái (lib/work-item-status.ts) — app mới đọc trường này để hiện đúng nhãn.

import { isWorkStatus, type WorkStatus } from "@/lib/work-item-status";

export type MobileLegacyStatus = "TODO" | "IN_PROGRESS" | "DONE";
export type MobileStatusDetail = WorkStatus;

/** Trạng thái 3 giá trị cho app cũ. Hủy → DONE; giá trị khác ngoài Đang làm / Xong → TODO. */
export function toMobileStatus(status: string | null | undefined): MobileLegacyStatus {
  if (status === "IN_PROGRESS" || status === "DONE") return status;
  if (status === "CANCELLED") return "DONE";
  return "TODO";
}

/** Đủ 6 trạng thái; giá trị lạ → TODO. */
export function toMobileStatusDetail(status: string | null | undefined): MobileStatusDetail {
  return isWorkStatus(status) ? status : "TODO";
}
