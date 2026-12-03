// Ngày giờ theo giờ Việt Nam cho file Bộ nhớ công ty tự dựng — THUẦN.

import { vnParts } from "@/lib/vn-time";

const pad2 = (n: number) => String(n).padStart(2, "0");

/** "18/11/2026 14:05" (giờ VN, 24h). */
export function formatVnDateTime(date: Date): string {
  const p = vnParts(date);
  return `${pad2(p.day)}/${pad2(p.month)}/${p.year} ${pad2(p.hour)}:${pad2(p.minute)}`;
}
