// Định dạng số / ngày của Finance (OGS-69). THUẦN — dùng được ở server component lẫn client.

/** 110000000 → "110.000.000". */
export function formatVnd(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  return n.toLocaleString("vi-VN", { maximumFractionDigits: 0 });
}

/** "2027-01-15" → "15/01/2027". */
export function formatYmd(ymd: string | null | undefined): string {
  if (!ymd) return "—";
  const [y, m, d] = ymd.split("-");
  return `${d}/${m}/${y}`;
}

/** 0.25 → "25%"; null → "—". */
export function formatPercent(ratio: number | null): string {
  if (ratio === null) return "—";
  return `${(ratio * 100).toLocaleString("vi-VN", { maximumFractionDigits: 1 })}%`;
}

/** Tìm không phân biệt hoa thường / dấu tiếng Việt; ô tìm trống → khớp hết. */
export function matchSearch(q: string, ...fields: (string | null | undefined)[]): boolean {
  const norm = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").replace(/đ/gi, "d").toLowerCase();
  const needle = norm(q.trim());
  if (!needle) return true;
  return fields.some((f) => f && norm(f).includes(needle));
}
