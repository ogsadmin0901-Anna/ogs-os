// OGS-401 (Anna chốt 30/12 12:42) — MỘT hàm số dư ngân hàng cho Tổng quan /finance và tab Ngân hàng & Đối soát (OGS-404). THUẦN (không DB).
// Đọc DB: bank-balance-queries.ts. Test: bank-balance-model.test.ts.
//  - Số dư đầu kỳ (OGS-449, Anna 02/01/2027 — thay luật "không cộng dồn" của OGS-401): = số dư cuối kỳ trước trên OS. Chỉ kỳ ĐẦU TIÊN (tháng
//    sớm nhất có Opening (sao kê) ở Bảng B sheet 06 — file FO, thực tế 01/2026) lấy Opening từ FO; các tháng sau = Opening kỳ đầu + vào − ra
//    của mọi tháng trước (carriedOpeningOf) → không cần nhập Opening từng tháng. Tháng trước kỳ đầu / chưa có Opening nào → null.
//    Bảng đối chiếu số dư sao kê từng tháng (balanceCheckRows) vẫn so theo Opening FO của chính tháng (truyền 1 dòng).
//  - Tiền vào = Σ Money In; Tiền ra = Σ Money Out + Phí + VAT phí (tổng sheet 05 theo tháng — đúng các cột của Bảng B), mọi tài khoản gộp.
//  - Số dư cuối kỳ = Đầu kỳ + Tiền vào − Tiền ra (null khi chưa có đầu kỳ). Kỳ nhiều tháng: đầu kỳ của tháng đầu, vào / ra cộng mọi tháng.
//  - Thu thực tế / Chi thực tế của Tổng quan = Tiền vào / Tiền ra này, BỎ tiền gửi + góp vốn (OGS-449 — finance-dashboard-model.ts).

import type { MonthRow } from "@/lib/finance/bank-sheet06-model";

export interface BankBalance {
  /** Tháng đầu / cuối kỳ "YYYY-MM". */
  fromMonth: string;
  toMonth: string;
  /** Số dư đầu kỳ: tháng đầu tiên = Opening FO; tháng sau = cuối kỳ trước trên OS (OGS-449); null = chưa có Opening FO nào tới tháng đó. */
  opening: number | null;
  /** OGS-449: nguồn số dư đầu kỳ — "FO" (Opening của kỳ đầu tiên) / "CARRIED" (cuối kỳ trước trên OS) / null (chưa có). */
  openingSource: "FO" | "CARRIED" | null;
  /** Tiền vào (Money In). */
  moneyIn: number;
  /** Money Out (chưa gồm phí). */
  moneyOut: number;
  /** Phí + VAT phí. */
  fees: number;
  /** Tiền ra = Money Out + Phí + VAT phí. */
  totalOut: number;
  /** Số dư cuối kỳ = Đầu kỳ + Tiền vào − Tiền ra; null khi chưa có đầu kỳ. */
  closing: number | null;
  /** Kỳ có giao dịch NH (vào / ra / phí khác 0) — không có thì Thu / Chi thực tế hiện "Chưa có dữ liệu", không hiện 0. */
  hasActivity: boolean;
}

const numOf = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Vào / ra của 1 dòng Bảng B. */
function flowsOf(row: MonthRow | undefined): { moneyIn: number; moneyOut: number; fees: number } {
  const r = row?.record;
  return {
    moneyIn: numOf(r?.["Tiền vào (sheet 05)"]) ?? 0,
    moneyOut: numOf(r?.["Tiền ra (sheet 05)"]) ?? 0,
    fees: numOf(r?.["Phí + VAT (sheet 05)"]) ?? 0,
  };
}

/** Tháng sớm nhất có Opening (sao kê) — kỳ đầu tiên (file FO); không có → null. */
export function firstOpeningMonthOf(rows: readonly MonthRow[]): string | null {
  let first: string | null = null;
  for (const r of rows) if (numOf(r.record["Opening (sao kê)"]) !== null && (first === null || r.month < first)) first = r.month;
  return first;
}

/**
 * OGS-449: số dư đầu kỳ của tháng `month` = Opening FO của kỳ đầu tiên + Σ (vào − ra) các tháng từ kỳ đầu tới trước `month`. `rows` phải có
 * đủ các tháng từ kỳ đầu (buildBankMonthRows tự nạp). Tháng trước kỳ đầu / chưa có Opening nào → null.
 */
export function carriedOpeningOf(rows: readonly MonthRow[], month: string): { opening: number | null; source: BankBalance["openingSource"] } {
  const first = firstOpeningMonthOf(rows);
  if (first === null || month < first) return { opening: null, source: null };
  let opening = numOf(rows.find((r) => r.month === first)?.record["Opening (sao kê)"]) ?? 0;
  for (const r of rows) {
    if (r.month < first || r.month >= month) continue;
    const f = flowsOf(r);
    opening += f.moneyIn - f.moneyOut - f.fees;
  }
  return { opening, source: month === first ? "FO" : "CARRIED" };
}

/** Số dư ngân hàng của kỳ [fromMonth, toMonth] từ Bảng B (buildSheet06B — mọi tài khoản gộp). */
export function bankBalanceOf(rows: readonly MonthRow[], fromMonth: string, toMonth: string = fromMonth): BankBalance {
  const { opening, source } = carriedOpeningOf(rows, fromMonth);
  let moneyIn = 0;
  let moneyOut = 0;
  let fees = 0;
  for (const r of rows) {
    if (r.month < fromMonth || r.month > toMonth) continue;
    const f = flowsOf(r);
    moneyIn += f.moneyIn;
    moneyOut += f.moneyOut;
    fees += f.fees;
  }
  const totalOut = moneyOut + fees;
  return {
    fromMonth,
    toMonth,
    opening,
    openingSource: source,
    moneyIn,
    moneyOut,
    fees,
    totalOut,
    closing: opening === null ? null : opening + moneyIn - totalOut,
    hasActivity: moneyIn !== 0 || moneyOut !== 0 || fees !== 0,
  };
}

export interface BankMonthFlow {
  month: string;
  moneyIn: number;
  /** Money Out + Phí + VAT phí. */
  totalOut: number;
}

/** Tiền vào / ra từng tháng (biểu đồ thu – chi), đúng thứ tự `months`; tháng không có giao dịch → 0. */
export function bankFlowsByMonth(rows: readonly MonthRow[], months: readonly string[]): BankMonthFlow[] {
  return months.map((month) => {
    const f = flowsOf(rows.find((r) => r.month === month));
    return { month, moneyIn: f.moneyIn, totalOut: f.moneyOut + f.fees };
  });
}
