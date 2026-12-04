import { vnParts } from "@/lib/vn-time";

// Định dạng ngày / ô tiền + icon "+" dùng chung của trang khách hàng.

/** "2026-10-17" → "17/10/2026". */
export function formatYmd(value: string | null | undefined): string {
  if (!value) return "—";
  const [y, m, d] = value.slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
}

/** ISO → "14:05 17/10/2026" theo giờ VN. */
export function formatVnDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const p = vnParts(new Date(iso));
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(p.hour)}:${pad(p.minute)} ${pad(p.day)}/${pad(p.month)}/${p.year}`;
}

/** ISO → "17/10/2026" theo ngày lịch VN. */
export function formatVnDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const p = vnParts(new Date(iso));
  return `${String(p.day).padStart(2, "0")}/${String(p.month).padStart(2, "0")}/${p.year}`;
}

/** "YYYY-MM-DD" + n ngày. */
export function addDaysYmd(value: string, days: number): string {
  const [y, m, d] = value.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

export const MONEY_CELL = "whitespace-nowrap text-right tabular-nums";

export function PlusIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
      <path d="M8 3v10M3 8h10" />
    </svg>
  );
}
