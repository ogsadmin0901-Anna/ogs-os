// Ô tự tính của hồ sơ Commerce Operations (OGS-80 spec mục 6.2). THUẦN — dùng chung server + client; test: commerce-formulas.test.ts.
// Khách cần công thức khác → chỉ đổi file này.

import type { TriState } from "@/lib/commerce/commerce-catalog";
import type { CommerceLocale } from "@/lib/commerce/commerce-i18n";

// ---------- E-commerce: cờ đỏ ----------

export interface EcommerceFlags {
  /** "Thiếu tồn kho" — stockOk khác YES (NO hoặc chưa kiểm). */
  stockMissing: boolean;
  /** "Ưu đãi chưa duyệt" — voucherApproved khác YES. */
  voucherNotApproved: boolean;
}

export function ecommerceFlags(d: { stockOk: TriState; voucherApproved: TriState }): EcommerceFlags {
  return { stockMissing: d.stockOk !== "YES", voucherNotApproved: d.voucherApproved !== "YES" };
}

// ---------- Social / DTC: cửa sổ ghi nhận ----------

/** Chữ cửa sổ ghi nhận người nhập; trống → null ("Chưa nhập"). */
export function attributionWindowText(window: string | null | undefined): string | null {
  const v = window?.trim();
  return v ? v : null;
}

// ---------- Cross-border: biên ước tính ----------

export interface CrossBorderInput {
  sellPrice: number | null;
  fxRateToVnd: number | null;
  landedCostVnd: number | null;
  platformFeePct: number | null;
}

export interface CrossBorderMargin {
  /** Giá bán quy ra VND = sellPrice × fxRateToVnd. */
  priceVnd: number;
  /** Phí nền tảng = giáVND × platformFeePct / 100. */
  feeVnd: number;
  /** Biên % = (giáVND − landedCostVnd − phí) ÷ giáVND × 100, làm tròn 1 chữ số. Có thể âm. */
  marginPct: number;
}

const isNum = (v: number | null | undefined): v is number => typeof v === "number" && Number.isFinite(v);

/** Làm tròn 1 chữ số thập phân, nửa ra xa số 0 (−2,25 → −2,3), không trả −0. */
export function round1(x: number): number {
  const r = (Math.sign(x) * Math.round(Math.abs(x) * 10)) / 10;
  return Object.is(r, -0) ? 0 : r;
}

/** Biên ước tính; thiếu số, tỷ giá ≤ 0 hoặc giáVND = 0 → null ("Chưa có"). */
export function crossBorderMargin(d: CrossBorderInput): CrossBorderMargin | null {
  if (!isNum(d.sellPrice) || !isNum(d.fxRateToVnd) || !isNum(d.landedCostVnd) || !isNum(d.platformFeePct)) return null;
  if (d.fxRateToVnd <= 0) return null;
  const priceVnd = d.sellPrice * d.fxRateToVnd;
  if (priceVnd === 0) return null;
  const feeVnd = (priceVnd * d.platformFeePct) / 100;
  return { priceVnd, feeVnd, marginPct: round1(((priceVnd - d.landedCostVnd - feeVnd) / priceVnd) * 100) };
}

/** "30,0%" (vi) / "30.0%" (en) — luôn 1 chữ số thập phân. */
export function formatMarginPct(pct: number, locale: CommerceLocale = "vi"): string {
  return `${pct.toLocaleString(locale === "vi" ? "vi-VN" : "en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
}

/** Số tiền / số lượng hiển thị: "1.250.000" (vi) / "1,250,000" (en); có số lẻ thì giữ tối đa 4 chữ số. */
export function formatNumber(n: number, locale: CommerceLocale = "vi"): string {
  return n.toLocaleString(locale === "vi" ? "vi-VN" : "en-US", { maximumFractionDigits: 4 });
}
