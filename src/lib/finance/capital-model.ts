// OGS-449 (bổ sung Anna 02/01/2027 19:13) — Vốn góp của chủ sở hữu. THUẦN (không DB, không giờ hệ thống), dùng chung server + client.
// Đọc DB: deposit-queries.ts (loadCapitalTxns). Test: capital-model.test.ts.
//  - Đợt góp vốn = giao dịch NH có "Phân loại dòng tiền" (sheet 05) = "Góp vốn", chiều Vào. So không dấu.
//  - Góp vốn là dòng tiền tài chính, không phải thu hoạt động: KHÔNG vào Thu thực tế, hiện dòng riêng "Góp vốn" ở Dòng tiền (như tiền gửi).
//  - Ô "Vốn góp": lũy kế tới ngày cuối kỳ + phát sinh trong kỳ; bấm ô → danh sách các đợt.

import { headerKey } from "@/lib/finance/invoice-sheet03-model";

/** "Phân loại dòng tiền" là "Góp vốn" (so không dấu, bỏ ký tự đặc biệt). */
export function isCapitalCategory(category: string | null | undefined): boolean {
  return headerKey(category ?? "").includes("gopvon");
}

/** Giao dịch là 1 đợt góp vốn: phân loại "Góp vốn" VÀ chiều Vào. */
export function isCapitalTxn(t: { cashflowCategory: string | null | undefined; direction: string }): boolean {
  return t.direction === "IN" && isCapitalCategory(t.cashflowCategory);
}

export interface CapitalTxn {
  id: string;
  code: string;
  /** "YYYY-MM-DD". */
  date: string;
  amount: number;
  direction: string;
  cashflowCategory: string | null;
  counterparty: string | null;
  content: string | null;
}

export interface CapitalSummary {
  /** Ngày cuối kỳ "YYYY-MM-DD". */
  asOf: string;
  /** Lũy kế vốn góp tới ngày cuối kỳ. */
  total: number;
  /** Số đợt tới ngày cuối kỳ. */
  count: number;
  /** Phát sinh trong kỳ [from, to]. */
  inPeriod: number;
  periodCount: number;
  /** Các đợt tới ngày cuối kỳ (ngày tăng dần) — danh sách khi bấm ô. */
  rows: CapitalTxn[];
}

/** Vốn góp lũy kế tới `to` + phát sinh trong [from, to]. Giao dịch không phải góp vốn bị bỏ qua. */
export function capitalSummaryOf(txns: readonly CapitalTxn[], from: string, to: string): CapitalSummary {
  const rows = txns.filter((t) => isCapitalTxn(t) && t.date <= to).sort((a, b) => a.date.localeCompare(b.date) || a.code.localeCompare(b.code));
  let total = 0;
  let inPeriod = 0;
  let periodCount = 0;
  for (const t of rows) {
    total += t.amount;
    if (t.date >= from) {
      inPeriod += t.amount;
      periodCount++;
    }
  }
  return { asOf: to, total, count: rows.length, inPeriod, periodCount, rows };
}

/** Góp vốn theo tháng "YYYY-MM" (biểu đồ thu – chi bỏ phần này khỏi Tiền vào). */
export function capitalByMonth(txns: readonly Pick<CapitalTxn, "date" | "amount" | "direction" | "cashflowCategory">[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const t of txns) {
    if (!isCapitalTxn(t)) continue;
    const m = t.date.slice(0, 7);
    out.set(m, (out.get(m) ?? 0) + t.amount);
  }
  return out;
}
