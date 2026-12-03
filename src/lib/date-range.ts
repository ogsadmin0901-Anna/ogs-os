const MONTHS_VN = [
  "T1", "T2", "T3", "T4", "T5", "T6",
  "T7", "T8", "T9", "T10", "T11", "T12",
];

/**
 * Nhãn "target date" gọn cho list goal/KR từ start–end (giống Jira "Apr–Jun", "December").
 * - cả 2 ngày, cùng tháng       → "T6/2026"
 * - cả 2 ngày, cùng năm         → "T4–T6/2026"
 * - cả 2 ngày, khác năm         → "T11/2025–T2/2026"
 * - chỉ 1 ngày                  → "T6/2026"
 * - không có ngày               → null
 * Dùng getUTC* vì cột @db.Date lưu mốc 00:00 UTC (tránh lệch ngày do timezone).
 */
export function fmtMonthRange(start: Date | null | undefined, end: Date | null | undefined): string | null {
  const s = start ? new Date(start) : null;
  const e = end ? new Date(end) : null;
  if (!s && !e) return null;
  if (s && e) {
    const sm = s.getUTCMonth(), sy = s.getUTCFullYear();
    const em = e.getUTCMonth(), ey = e.getUTCFullYear();
    if (sm === em && sy === ey) return `${MONTHS_VN[em]}/${ey}`;
    if (sy === ey) return `${MONTHS_VN[sm]}–${MONTHS_VN[em]}/${ey}`;
    return `${MONTHS_VN[sm]}/${sy}–${MONTHS_VN[em]}/${ey}`;
  }
  const d = (e ?? s)!;
  return `${MONTHS_VN[d.getUTCMonth()]}/${d.getUTCFullYear()}`;
}

// ── Helpers cho cột @db.Date (lưu 00:00 UTC) — đọc bằng getUTC* để không lệch ngày theo timezone ──

const pad2 = (n: number) => String(n).padStart(2, "0");

/** "31/12/2026" — null nếu không có ngày. */
export function fmtDateVN(d: Date | string | null | undefined): string | null {
  if (!d) return null;
  const x = new Date(d);
  if (Number.isNaN(x.getTime())) return null;
  return `${pad2(x.getUTCDate())}/${pad2(x.getUTCMonth() + 1)}/${x.getUTCFullYear()}`;
}

/** "2026-12-31" cho <input type="date"> — "" nếu không có ngày. */
export function toYmd(d: Date | string | null | undefined): string {
  if (!d) return "";
  const x = new Date(d);
  if (Number.isNaN(x.getTime())) return "";
  return `${x.getUTCFullYear()}-${pad2(x.getUTCMonth() + 1)}-${pad2(x.getUTCDate())}`;
}

/** "Q4/2026" — quý của ngày (dùng nhóm/lọc goal theo ngày mục tiêu). */
export function quarterLabel(d: Date | string | null | undefined): string | null {
  if (!d) return null;
  const x = new Date(d);
  if (Number.isNaN(x.getTime())) return null;
  return `Q${Math.floor(x.getUTCMonth() / 3) + 1}/${x.getUTCFullYear()}`;
}

/** "vừa xong" · "5 phút trước" · "3 giờ trước" · "2 ngày trước" · "3 tuần trước" · "4 tháng trước". */
export function fmtRelativeVi(date: Date | string, now: number = Date.now()): string {
  const diffMin = Math.floor((now - new Date(date).getTime()) / 60000);
  if (diffMin < 1) return "vừa xong";
  if (diffMin < 60) return `${diffMin} phút trước`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} giờ trước`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay} ngày trước`;
  if (diffDay < 35) return `${Math.floor(diffDay / 7)} tuần trước`;
  if (diffDay < 365) return `${Math.floor(diffDay / 30)} tháng trước`;
  return `${Math.floor(diffDay / 365)} năm trước`;
}
