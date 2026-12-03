/**
 * Format số kèm dấu phân cách nghìn theo vi-VN.
 * VD: 300000000 → "300.000.000" · 4.5 → "4,5" · 1234.5 → "1.234,5"
 */
export function formatNumber(n: number, maxDecimals = 1): string {
  if (!Number.isFinite(n)) return "—";
  return n.toLocaleString("vi-VN", {
    maximumFractionDigits: Number.isInteger(n) ? 0 : maxDecimals,
  });
}
