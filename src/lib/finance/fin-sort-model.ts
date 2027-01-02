// OGS-445 — giá trị sắp xếp cho các bảng danh sách Tài chính (V4Table / OsTable). Việc sắp dùng chung sortRows / nextSort của bảng OS
// (src/lib/app-shell/shell-ux-model.ts: 3 lần bấm, chữ theo tiếng Việt, ô trống luôn cuối) — file này chỉ đổi 1 ô thành giá trị để so.
//  - Status: số thứ tự theo danh sách dưới — lần bấm 1 (tăng dần) đưa việc cần xử lý lên đầu (PO chốt Q1 = A); lần 2 đảo lại.
//  - Cột 2 dòng (Client / Brand): tên khách rồi tới tên brand.

import type { SortValue } from "@/lib/app-shell/shell-ux-model";
import { ARAP_ALERTS, type ArApAlert } from "@/lib/finance/arap-tab-model";
import type { BankReconStatus } from "@/lib/finance/bank-tab-model";
import { MATCH_STATUS, type MatchStatusText } from "@/lib/finance/bank-sheet06-model";
import type { DepositStatus } from "@/lib/finance/deposit-model";
import type { ExpenseStatusCode } from "@/lib/finance/expense-tab-model";
import type { InvoiceStatusCode } from "@/lib/finance/finance-filter-model";
import { ACCEPTED_CONTRACT_STATUSES } from "@/lib/finance/finance-catalog";
import { ANNEX_STATUSES } from "@/lib/annexes/annex-model";

/** Hóa đơn: Quá hạn → Thu một phần → Chưa thu → Đã thu đủ. */
export const REVENUE_STATUS_SORT: readonly InvoiceStatusCode[] = ["OVERDUE", "PARTIAL", "UNPAID", "PAID"];
/** Khoản chi: Quá hạn → Trả một phần → Chưa trả → Chờ duyệt → Đã thanh toán → Từ chối. */
export const EXPENSE_STATUS_SORT: readonly ExpenseStatusCode[] = ["OVERDUE", "PARTIAL", "UNPAID", "CHO_DUYET", "PAID", "TU_CHOI"];
/** Giao dịch NH: Vượt số tiền → Khớp một phần → Chưa khớp → Đã khớp. */
export const BANK_STATUS_SORT: readonly BankReconStatus[] = ["OVER", "PARTIAL", "UNMATCHED", "MATCHED"];
/** Tiền gửi: Đang giữ → Đã tất toán. */
export const DEPOSIT_STATUS_SORT: readonly DepositStatus[] = ["HOLDING", "CLOSED"];
/** Bảng A đối soát: Chưa khớp → Khớp. */
export const MATCH_STATUS_SORT: readonly MatchStatusText[] = [MATCH_STATUS.UNMATCHED, MATCH_STATUS.MATCHED];

/** Hợp đồng: theo tiến trình (Đang review → … → Hủy → Tạm dừng cũ) — việc đang làm trước. */
export const CONTRACT_STATUS_SORT: readonly string[] = ACCEPTED_CONTRACT_STATUSES;

/**
 * Bảng Phụ lục (gộp phụ lục V6.3 + phụ lục cũ loại hợp đồng): phụ lục V6.3 theo tiến trình 6 bước (Chưa bắt đầu → … → Không áp dụng),
 * rồi tới phụ lục cũ theo tiến trình hợp đồng.
 */
export function annexListStatusRank(kind: "annex" | "legacy", status: string): number | null {
  if (kind === "annex") return rankIn<string>(ANNEX_STATUSES, status);
  const r = rankIn(CONTRACT_STATUS_SORT, status);
  return r === null ? null : ANNEX_STATUSES.length + r;
}

/** Số thứ tự của giá trị trong danh sách; không có → null (ô trống, nằm cuối). */
export function rankIn<V>(order: readonly V[], value: V | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const i = order.indexOf(value);
  return i < 0 ? null : i;
}

/** Phải thu / Phải trả: theo cảnh báo gấp nhất của dòng (Quá hạn → Sắp đến hạn → Một phần → Không có hạn); không cảnh báo → null. */
export function alertRank(alerts: readonly ArApAlert[]): number | null {
  const ranks = alerts.map((a) => ARAP_ALERTS.indexOf(a)).filter((i) => i >= 0);
  return ranks.length ? Math.min(...ranks) : null;
}

/**
 * Cột 2 dòng: sắp theo dòng chính, bằng nhau mới tới dòng phụ. Ghép bằng ký tự Tab (đứng trước khoảng trắng và mọi chữ khi so tiếng
 * Việt) → "An" + brand luôn trước "An Bình". Dòng chính trống → null (nằm cuối).
 */
export function pairSortValue(main: string | null | undefined, sub: string | null | undefined): SortValue {
  const m = main?.trim();
  if (!m) return null;
  const s = sub?.trim();
  return s ? `${m}\t${s}` : m;
}
