// Xuất Excel 6 mục đích của /finance (OGS-203, spec mục 7) — THUẦN (không DB, không giờ hệ thống), dùng chung route
// src/app/api/finance/export/route.ts + nút Xuất Excel (finance-export-menu.tsx). Test: finance-export-model.test.ts.
//
//  1. view   — Bảng đang xem: đúng cột + dòng của tab / mục con đang mở (theo bộ lọc trên URL).
//  2. ledger — Sổ thu chi (gửi kế toán): sheet Thu (cột tab Revenue & Invoice + Loại doanh thu, Hình thức thu) + sheet Chi (cột tab
//              Expense & Payment + Category, Sub-category, Account_Code, PIT %, PIT tiền).
//  3. arap   — Công nợ: sheet AR (hóa đơn chưa thu đủ) + sheet AP (khoản chi chưa trả).
//  4. bank   — Sao kê & đối soát NH: giao dịch NH trong kỳ, số dư chạy, mã hóa đơn / khoản chi đã khớp.
//  5. pnl    — P&L theo tháng: dòng của tab P&L, mỗi tháng trong kỳ 1 cột (+ cột Tổng kỳ).
//  6. ceo    — Báo cáo tháng cho CEO: 3 sheet KPI (4 thẻ Dashboard), P&L, Công nợ tổng AR / AP.
// Bộ lọc: From–To + Client + Brand của trang (Status chỉ áp cho "Bảng đang xem" — mỗi tab một bộ trạng thái). Không có dữ liệu → file vẫn
// có dòng tiêu đề. Payroll chỉ là dòng chi tổng — không có cột lương từng người (khoản chi không lưu tên nhân viên).

import type { DashPnl } from "@/lib/finance/finance-dashboard-model";
import { monthOfYmd, monthsEndingAt } from "@/lib/finance/finance-filter-model";
import type { PnlCell, PnlRowKey } from "@/lib/finance/pnl-model";

export const EXPORT_PURPOSES = ["view", "ledger", "arap", "bank", "pnl", "ceo"] as const;
export type ExportPurpose = (typeof EXPORT_PURPOSES)[number];

/** Phần <mục đích> của tên file (chữ không dấu, không khoảng trắng). */
export const EXPORT_PURPOSE_SLUG: Record<ExportPurpose, string> = {
  view: "BangDangXem",
  ledger: "SoThuChi",
  arap: "CongNo",
  bank: "SaoKeNganHang",
  pnl: "PnL",
  ceo: "BaoCaoCEO",
};

export function parseExportPurpose(value: unknown): ExportPurpose | null {
  return typeof value === "string" && (EXPORT_PURPOSES as readonly string[]).includes(value) ? (value as ExportPurpose) : null;
}

/** Tên file: OGS_FIN_<mục đích>_<từ>_<đến>.xlsx (từ / đến = "YYYY-MM-DD" của bộ lọc). */
export function exportFileName(purpose: ExportPurpose, from: string, to: string): string {
  return `OGS_FIN_${EXPORT_PURPOSE_SLUG[purpose]}_${from}_${to}.xlsx`;
}

// ---------- Sheet ----------

/**
 * Kiểu ô: money = số VND (định dạng #,##0); date = "YYYY-MM-DD" → ô ngày; percent = số % (1 số lẻ); number; text.
 * OGS-249 (sheet 03): vnd = số VND hiện kèm ₫ (#,##0 ₫); ratio = tỉ lệ (0.08) hiện "8.0%".
 */
export type ExportCellKind = "text" | "money" | "date" | "number" | "percent" | "vnd" | "ratio";
export type ExportValue = string | number | null;

export interface ExportColumn {
  header: string;
  kind?: ExportCellKind;
  width?: number;
}

export interface ExportSheet {
  name: string;
  columns: ExportColumn[];
  rows: ExportValue[][];
}

/** Tên sheet Excel: ≤ 31 ký tự, không có \ / ? * [ ] :, không trùng trong file (thêm " (2)"…). */
export function safeSheetNames(names: readonly string[]): string[] {
  const used = new Set<string>();
  return names.map((raw) => {
    const base = (raw.replace(/[\\/?*[\]:]/g, "-").trim() || "Sheet").slice(0, 31);
    let name = base;
    for (let i = 2; used.has(name.toLowerCase()); i++) name = `${base.slice(0, 31 - ` (${i})`.length)} (${i})`;
    used.add(name.toLowerCase());
    return name;
  });
}

/** Ô chữ bắt đầu bằng = + - @ (công thức) → thêm ' phía trước để Excel không chạy công thức trong dữ liệu người nhập. */
export function safeText(v: string): string {
  return /^[=+\-@\t\r]/.test(v) && v !== "—" ? `'${v}` : v;
}

// ---------- Kỳ tháng ----------

/** Số tháng tối đa của file P&L theo tháng (kỳ dài hơn → lấy các tháng cuối, kết thúc ở tháng chứa To). */
export const MAX_EXPORT_MONTHS = 36;

/** Các tháng "YYYY-MM" giao với khoảng From–To (tăng dần), tối đa MAX_EXPORT_MONTHS tháng cuối. */
export function monthsInRange(from: string, to: string): string[] {
  const [fy, fm] = monthOfYmd(from).split("-").map(Number);
  const [ty, tm] = monthOfYmd(to).split("-").map(Number);
  const count = (ty - fy) * 12 + (tm - fm) + 1;
  if (count <= 0) return [monthOfYmd(to)];
  return monthsEndingAt(monthOfYmd(to), Math.min(count, MAX_EXPORT_MONTHS));
}

// ---------- P&L theo tháng ----------

const cellValue = (c: PnlCell | undefined): number | null => (c && c.t === "num" ? c.v : null);

/**
 * Bảng P&L theo tháng: [dòng, tháng 1, …, tháng n, Tổng kỳ]. Tổng kỳ của dòng tiền = cộng các tháng; Biên gộp % = Lãi gộp / Doanh thu
 * của tổng kỳ (Doanh thu = 0 → trống). % làm tròn 1 số lẻ, tiền làm tròn đồng.
 */
export function pnlMonthlyRows(pnl: DashPnl, labelOf: (key: PnlRowKey) => string): ExportValue[][] {
  const total = (key: PnlRowKey) => {
    const row = pnl.rows.find((r) => r.key === key);
    return row ? row.cells.reduce((s, c) => s + (cellValue(c) ?? 0), 0) : 0;
  };
  return pnl.rows.map((r) => {
    const cells = r.cells.map((c) => {
      const v = cellValue(c);
      return v === null ? null : r.unit === "percent" ? Math.round(v * 10) / 10 : Math.round(v);
    });
    let sum: number | null;
    if (r.unit === "percent") {
      const revenue = total("REVENUE");
      sum = revenue === 0 ? null : Math.round((total("GROSS") / revenue) * 1000) / 10;
    } else {
      // OGS-406: dòng chưa có nguồn số (Khấu hao, Thuế TNDN — mọi ô N/A) → tổng kỳ cũng trống, không ghi 0.
      sum = cells.every((c) => c === null) ? null : Math.round(r.cells.reduce((s, c) => s + (cellValue(c) ?? 0), 0));
    }
    return [labelOf(r.key), ...cells, sum];
  });
}

// ---------- Sao kê ngân hàng ----------

export interface BankStatementTxn {
  date: string;
  code: string;
  direction: string;
  amount: number;
  account: string | null;
  counterparty: string | null;
  content: string | null;
  /** Mã hóa đơn (qua chặng thu) + mã khoản chi đã nối giao dịch này. */
  matched: string[];
}

/**
 * Dòng sao kê theo thứ tự ngày (cùng ngày theo mã): [ngày, mã, tài khoản, đối tác, mô tả, tiền vào, tiền ra, số dư, đã khớp].
 * Số dư = số dư đầu kỳ (Vào − Ra trước From) cộng dồn. Giao dịch NH chưa có cột số dư theo tài khoản → số dư chung mọi tài khoản.
 */
export function bankStatementRows(opening: number, txns: readonly BankStatementTxn[]): ExportValue[][] {
  const sorted = [...txns].sort((a, b) => (a.date === b.date ? a.code.localeCompare(b.code) : a.date < b.date ? -1 : 1));
  let balance = opening;
  return sorted.map((t) => {
    const inAmt = t.direction === "IN" ? t.amount : null;
    const outAmt = t.direction === "OUT" ? t.amount : null;
    balance += (inAmt ?? 0) - (outAmt ?? 0);
    return [t.date, t.code, t.account, t.counterparty, t.content, inAmt, outAmt, balance, t.matched.length ? [...new Set(t.matched)].sort().join(", ") : null];
  });
}

// ---------- Công nợ ----------

export interface ArFact {
  code: string;
  partner: string | null;
  project: string | null;
  date: string | null;
  due: string | null;
  gross: number;
  received: number;
  outstanding: number;
  daysOverdue: number;
}

export interface ApFact {
  code: string;
  partner: string | null;
  project: string | null;
  date: string;
  /** OGS-403: Hạn thanh toán "YYYY-MM-DD" | null. */
  due: string | null;
  gross: number;
  /** OGS-403: Đã thanh toán = Σ đợt chi chưa xoá (trả nhiều đợt). */
  paid: number;
  /** Số ngày quá hạn (0 = chưa quá hạn / không có hạn). */
  daysOverdue: number;
}

/** AR: hóa đơn còn phải thu > 0. Cột: mã, đối tác, dự án, ngày, hạn, tổng, đã thu, còn lại, số ngày quá hạn. */
export function arRows(facts: readonly ArFact[]): ExportValue[][] {
  return facts
    .filter((f) => f.outstanding > 0)
    .map((f) => [f.code, f.partner, f.project, f.date, f.due, f.gross, f.received, f.outstanding, f.daysOverdue > 0 ? f.daysOverdue : 0]);
}

/**
 * AP (OGS-403): khoản chi đã duyệt còn phải trả > 0 (nơi gọi lọc khoản đã duyệt). Cột: mã, đối tác, dự án, ngày, hạn, tổng gồm VAT, đã trả
 * (Σ đợt chi), còn lại, số ngày quá hạn.
 */
export function apRows(facts: readonly ApFact[]): ExportValue[][] {
  return facts
    .filter((f) => f.gross - f.paid > 0)
    .map((f) => [f.code, f.partner, f.project, f.date, f.due, f.gross, f.paid, f.gross - f.paid, f.daysOverdue > 0 ? f.daysOverdue : 0]);
}

/** Tổng công nợ (sheet Công nợ tổng của báo cáo CEO): [tổng còn lại, số chứng từ, phần quá hạn]. */
export function debtTotals(ar: readonly ExportValue[][], ap: readonly ExportValue[][]): { ar: number; arCount: number; arOverdue: number; ap: number; apCount: number } {
  const n = (v: ExportValue) => (typeof v === "number" ? v : 0);
  return {
    ar: ar.reduce((s, r) => s + n(r[7]), 0),
    arCount: ar.length,
    arOverdue: ar.reduce((s, r) => (n(r[8]) > 0 ? s + n(r[7]) : s), 0),
    ap: ap.reduce((s, r) => s + n(r[7]), 0),
    apCount: ap.length,
  };
}
