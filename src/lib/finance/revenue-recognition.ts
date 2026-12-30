// OGS-401 (D1 — Anna chốt 30/12): MỘT luật "Doanh thu ghi nhận" cho Tổng quan /finance, tab P&L, tab Doanh thu & Hóa đơn và CEO Command
// Center. THUẦN (không DB). Điều kiện DB tương ứng: finance-scope.ts revenueDateWhere. Test: revenue-recognition.test.ts.
//  - Ngày tính kỳ của hóa đơn = Ngày ghi nhận doanh thu (Revenue Recognition Date); hóa đơn trống ngày đó (hóa đơn cũ) → ngày hóa đơn;
//    trống cả 2 → không vào kỳ nào.
//  - Doanh thu ghi nhận = Σ tiền TRƯỚC VAT của hóa đơn loại Doanh thu (countsAsRevenue). Đặt cọc, Thu hộ (TK 3388) không cộng — chúng chỉ
//    nằm trong dòng tiền (sổ ngân hàng).

import { countsAsRevenue } from "@/lib/finance/finance-catalog";

export interface RevenueDates {
  /** "YYYY-MM-DD" | null. */
  revenueRecognitionDate: string | null;
  /** "YYYY-MM-DD" | null. */
  issueDate: string | null;
}

/** Ngày tính kỳ doanh thu (D1): ngày ghi nhận, trống thì ngày hóa đơn; trống cả 2 → null. */
export function revenueDateOf(inv: RevenueDates): string | null {
  return inv.revenueRecognitionDate ?? inv.issueDate;
}

/** Hóa đơn thuộc kỳ [from, to] ("YYYY-MM-DD", gồm 2 đầu) theo D1. */
export function inRevenuePeriod(inv: RevenueDates, from: string, to: string): boolean {
  const d = revenueDateOf(inv);
  return !!d && d >= from && d <= to;
}

/** Doanh thu ghi nhận (trước VAT) của kỳ [from, to] theo D1 — chỉ loại Doanh thu. */
export function recognizedRevenueOf(invoices: readonly (RevenueDates & { amountExVat: number; revenueType: string })[], from: string, to: string): number {
  return invoices.reduce((s, i) => (countsAsRevenue(i.revenueType) && inRevenuePeriod(i, from, to) ? s + i.amountExVat : s), 0);
}
