import type { AppLocale } from "@/i18n/locale";
import { formatMoney, formatMoneyCompact, formatNumber as formatLocaleNumber } from "@/lib/locale-format";
// Tiền & số lượng của phần Bán hàng (CRM). Tiền VND lưu Float đã làm tròn tới đồng (an toàn tới ~9e15);
// số lượng Float tối đa 3 số lẻ. Mọi phép cộng / nhân tiền phải đi qua roundMoney để không trôi số lẻ.

/** Làm tròn tiền tới đồng. */
export function roundMoney(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value);
}

/** Làm tròn số lượng tới 3 số lẻ. */
export function roundQty(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 1000) / 1000;
}

/** Cộng một dãy tiền (làm tròn kết quả). */
export function sumMoney(values: readonly number[]): number {
  return roundMoney(values.reduce((sum, v) => sum + (Number.isFinite(v) ? v : 0), 0));
}

const VND = new Intl.NumberFormat("vi-VN");

/** 1250000 → "1.250.000 ₫". */
export function formatVnd(value: number | null | undefined, locale: AppLocale = "vi"): string {
  if (locale !== "vi") return formatMoney(roundMoney(value ?? 0), locale);
  return `${VND.format(roundMoney(value ?? 0))} ₫`;
}

/** 1250000 → "1.250.000" (không ký hiệu, cho bảng). */
export function formatMoneyPlain(value: number | null | undefined, locale: AppLocale = "vi"): string {
  if (locale !== "vi") return formatLocaleNumber(roundMoney(value ?? 0), locale, 0);
  return VND.format(roundMoney(value ?? 0));
}

/** 1.5 → "1,5"; 2 → "2". */
export function formatQty(value: number | null | undefined, locale: AppLocale = "vi"): string {
  if (locale !== "vi") return formatLocaleNumber(roundQty(value ?? 0), locale, 3);
  return new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 3 }).format(roundQty(value ?? 0));
}

/** 1250000 → "1,25 tr" · 2500000000 → "2,5 tỷ" (thẻ tổng quan). */
export function formatVndCompact(value: number | null | undefined, locale: AppLocale = "vi"): string {
  const v = roundMoney(value ?? 0);
  if (locale !== "vi") return Math.abs(v) >= 1_000_000 ? formatMoneyCompact(v, locale, 2) : formatMoney(v, locale);
  const abs = Math.abs(v);
  const fmt = (n: number) => new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2 }).format(n);
  if (abs >= 1_000_000_000) return `${fmt(v / 1_000_000_000)} tỷ`;
  if (abs >= 1_000_000) return `${fmt(v / 1_000_000)} tr`;
  return `${VND.format(v)} ₫`;
}
