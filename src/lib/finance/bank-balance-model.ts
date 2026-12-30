// OGS-401 (Anna chốt 30/12 12:42) — MỘT hàm số dư ngân hàng cho Tổng quan /finance và tab Ngân hàng & Đối soát (OGS-404). THUẦN (không DB).
// Đọc DB: bank-balance-queries.ts. Test: bank-balance-model.test.ts.
//  - Số dư đầu kỳ = Opening (sao kê) của THÁNG ĐẦU kỳ ở Bảng B sheet 06 (nhập từ file FO "OGS_FIN_Operations_Master" — nút Nhập từ Sheet,
//    OGS-395). KHÔNG tự cộng dồn từ đầu, KHÔNG lấy cuối tháng trước bù: thiếu Opening → null ("Chưa có số dư đầu kỳ từ FO").
//  - Tiền vào = Σ Money In; Tiền ra = Σ Money Out + Phí + VAT phí (tổng sheet 05 theo tháng — đúng các cột của Bảng B), mọi tài khoản gộp.
//  - Số dư cuối kỳ = Đầu kỳ + Tiền vào − Tiền ra (null khi chưa có đầu kỳ). Kỳ nhiều tháng: đầu kỳ của tháng đầu, vào / ra cộng mọi tháng.
//  - Thu thực tế / Chi thực tế của Tổng quan = Tiền vào / Tiền ra này (có cả cọc, thu hộ — sổ ngân hàng không tách loại thu).

import type { MonthRow } from "@/lib/finance/bank-sheet06-model";

export interface BankBalance {
  /** Tháng đầu / cuối kỳ "YYYY-MM". */
  fromMonth: string;
  toMonth: string;
  /** Opening (sao kê) của tháng đầu kỳ từ FO; null = chưa có. */
  opening: number | null;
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

/** Số dư ngân hàng của kỳ [fromMonth, toMonth] từ Bảng B (buildSheet06B — mọi tài khoản gộp). */
export function bankBalanceOf(rows: readonly MonthRow[], fromMonth: string, toMonth: string = fromMonth): BankBalance {
  const first = rows.find((r) => r.month === fromMonth);
  const opening = numOf(first?.record["Opening (sao kê)"]);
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
