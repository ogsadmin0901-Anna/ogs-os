import { vnParts } from "@/lib/vn-time";

// Trục THÁNG / QUÝ của Roadmap "Dòng thời gian" — THUẦN (không React) → kiểm bằng node:test.
// Đơn vị là CHỈ SỐ THÁNG (năm × 12 + tháng 0–11): epic xếp theo tháng trọn, không có cột tuần / ngày (khác tab Timeline).
// Ngày lịch (@db.Date) về client là 00:00 UTC của đúng ngày VN → đọc bằng getUTC*; "hôm nay" = vnDateOnly(); thời điểm
// (createdAt) đổi sang tháng theo giờ VN. Gửi server ngày "YYYY-MM-DD" (ngày 1 / ngày cuối tháng).

/** năm × 12 + (tháng − 1). */
export type MonthIndex = number;
export type RoadmapZoom = "month" | "quarter";

export const ROADMAP_ZOOMS: readonly { value: RoadmapZoom; label: string; title: string }[] = [
  { value: "month", label: "Tháng", title: "Mỗi cột 1 tháng, khoảng 11 tháng quanh hôm nay" },
  { value: "quarter", label: "Quý", title: "Mỗi cột 1 quý, khoảng 2 năm" },
];

const MIN_YEAR = 2000;
const MAX_YEAR = 2100;
const MONTH_RE = /^(\d{4})-(\d{2})$/;
/** Số tháng trên trục theo mức thu phóng. */
const AXIS_MONTHS: Record<RoadmapZoom, number> = { month: 11, quarter: 24 };
/** Nút Trước / Sau dời trục bao nhiêu tháng. */
export const SHIFT_MONTHS: Record<RoadmapZoom, number> = { month: 3, quarter: 6 };

const pad2 = (n: number) => String(n).padStart(2, "0");

export const monthIndex = (year: number, month1to12: number): MonthIndex => year * 12 + (month1to12 - 1);
export const yearOf = (m: MonthIndex): number => Math.floor(m / 12);
/** Tháng 1–12. */
export const monthOf = (m: MonthIndex): number => (((m % 12) + 12) % 12) + 1;

/** Tháng của 1 ngày lịch (@db.Date = 00:00 UTC của ngày VN). */
export const monthOfDate = (d: Date): MonthIndex => d.getUTCFullYear() * 12 + d.getUTCMonth();

/** Tháng theo giờ VN của 1 thời điểm (createdAt…). */
export function monthOfInstant(d: Date): MonthIndex {
  const p = vnParts(d);
  return monthIndex(p.year, p.month);
}

export const daysInMonth = (m: MonthIndex): number => new Date(Date.UTC(yearOf(m), monthOf(m), 0)).getUTCDate();

/** Vị trí 1 ngày lịch trên trục (đơn vị tháng): giữa ngày đó trong tháng. */
export function monthPosition(d: Date): number {
  const m = monthOfDate(d);
  return m + (d.getUTCDate() - 0.5) / daysInMonth(m);
}

/** "2026-10". */
export const monthKey = (m: MonthIndex): string => `${String(yearOf(m)).padStart(4, "0")}-${pad2(monthOf(m))}`;

/** "2026-10" (năm 2000–2100) → chỉ số tháng; sai định dạng → null. */
export function parseMonthKey(raw: string | null | undefined): MonthIndex | null {
  const match = raw ? MONTH_RE.exec(raw.trim()) : null;
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  return year >= MIN_YEAR && year <= MAX_YEAR && month >= 1 && month <= 12 ? monthIndex(year, month) : null;
}

/** "T10". */
export const monthShort = (m: MonthIndex): string => `T${monthOf(m)}`;
/** "T10/2026". */
export const monthLabel = (m: MonthIndex): string => `T${monthOf(m)}/${yearOf(m)}`;
/** "Tháng 10/2026". */
export const monthLong = (m: MonthIndex): string => `Tháng ${monthOf(m)}/${yearOf(m)}`;

/** "T10/2026", "T10 – T12/2026", "T11/2026 – T2/2027". */
export function monthRangeLabel(start: MonthIndex, end: MonthIndex): string {
  if (start === end) return monthLabel(start);
  if (yearOf(start) === yearOf(end)) return `${monthShort(start)} – ${monthLabel(end)}`;
  return `${monthLabel(start)} – ${monthLabel(end)}`;
}

/** Tháng đầu quý chứa `m`. */
export const quarterStart = (m: MonthIndex): MonthIndex => m - ((monthOf(m) - 1) % 3);
/** "Q4/2026". */
export const quarterLabel = (m: MonthIndex): string => `Q${Math.floor((monthOf(m) - 1) / 3) + 1}/${yearOf(m)}`;

/** Ngày 1 của tháng, "YYYY-MM-DD". */
export const firstDayYmd = (m: MonthIndex): string => `${monthKey(m)}-01`;
/** Ngày cuối tháng, "YYYY-MM-DD". */
export const lastDayYmd = (m: MonthIndex): string => `${monthKey(m)}-${pad2(daysInMonth(m))}`;
/** 00:00 UTC ngày 1 / ngày cuối tháng (đúng kiểu cột @db.Date về client). */
export const firstDayDate = (m: MonthIndex): Date => new Date(Date.UTC(yearOf(m), monthOf(m) - 1, 1));
export const lastDayDate = (m: MonthIndex): Date => new Date(Date.UTC(yearOf(m), monthOf(m), 0));

// ── Trục ──

export interface AxisColumn {
  /** Khoá tháng đầu cột ("2026-10"). */
  key: string;
  start: MonthIndex;
  /** Số tháng của cột (tháng: 1, quý: 3). */
  span: number;
  /** "T10" / "Q4". */
  label: string;
  /** Dòng phụ: quý → "T10 – T12". */
  sub: string | null;
  /** "Tháng 10/2026" / "Quý 4/2026". */
  title: string;
  /** Cột chứa hôm nay. */
  current: boolean;
}

export interface AxisGroup {
  key: string;
  /** "Q4/2026" (xem theo tháng) / "2026" (xem theo quý). */
  label: string;
  /** Số tháng của nhóm (cắt theo trục). */
  months: number;
}

export interface RoadmapAxis {
  zoom: RoadmapZoom;
  /** Tháng đầu trục. */
  start: MonthIndex;
  /** Số tháng trên trục. */
  months: number;
  columns: AxisColumn[];
  groups: AxisGroup[];
  currentMonth: MonthIndex;
  /** Vị trí hôm nay (0–1) trên trục; null = ngoài trục. */
  todayAt: number | null;
}

/** Tháng đầu trục mặc định: xem theo tháng → 1 tháng trước hôm nay; theo quý → quý trước quý hiện tại. */
export function defaultAxisStart(zoom: RoadmapZoom, current: MonthIndex): MonthIndex {
  return zoom === "month" ? current - 1 : quarterStart(current) - 3;
}

/** Tháng đầu trục: `from` (URL) nếu có — xem theo quý thì lùi về đầu quý; không có → mặc định. */
export function axisStart(zoom: RoadmapZoom, from: MonthIndex | null, current: MonthIndex): MonthIndex {
  if (from === null) return defaultAxisStart(zoom, current);
  return zoom === "quarter" ? quarterStart(from) : from;
}

function monthColumns(start: MonthIndex, months: number, current: MonthIndex): AxisColumn[] {
  return Array.from({ length: months }, (_, i) => {
    const m = start + i;
    return { key: monthKey(m), start: m, span: 1, label: monthShort(m), sub: null, title: monthLong(m), current: m === current };
  });
}

function quarterColumns(start: MonthIndex, months: number, current: MonthIndex): AxisColumn[] {
  return Array.from({ length: Math.ceil(months / 3) }, (_, i) => {
    const q = start + i * 3;
    const label = quarterLabel(q);
    return {
      key: monthKey(q), start: q, span: 3, label: label.split("/")[0], sub: `${monthShort(q)} – ${monthShort(q + 2)}`,
      title: `Quý ${label.slice(1)}`, current: current >= q && current < q + 3,
    };
  });
}

/** Nhóm tiêu đề: mỗi quý (xem theo tháng) / mỗi năm (xem theo quý), cắt theo trục. */
function axisGroups(zoom: RoadmapZoom, start: MonthIndex, months: number): AxisGroup[] {
  const groups: AxisGroup[] = [];
  for (let m = start; m < start + months; m++) {
    const label = zoom === "month" ? quarterLabel(m) : String(yearOf(m));
    const last = groups[groups.length - 1];
    if (last && last.label === label) groups[groups.length - 1] = { ...last, months: last.months + 1 };
    else groups.push({ key: monthKey(m), label, months: 1 });
  }
  return groups;
}

export interface AxisInput {
  zoom: RoadmapZoom;
  /** Tháng đầu trục chọn trên URL (null = mặc định quanh hôm nay). */
  from: MonthIndex | null;
  /** 00:00 UTC của ngày lịch VN hôm nay (vnDateOnly()). */
  today: Date;
}

export function buildRoadmapAxis({ zoom, from, today }: AxisInput): RoadmapAxis {
  const currentMonth = monthOfDate(today);
  const start = axisStart(zoom, from, currentMonth);
  const months = AXIS_MONTHS[zoom];
  const columns = zoom === "month" ? monthColumns(start, months, currentMonth) : quarterColumns(start, months, currentMonth);
  const at = (monthPosition(today) - start) / months;
  return { zoom, start, months, columns, groups: axisGroups(zoom, start, months), currentMonth, todayAt: at >= 0 && at <= 1 ? at : null };
}

/** Tỉ lệ (0–1) của 1 vị trí tháng trên trục (có thể < 0 / > 1 khi nằm ngoài). */
export const axisFraction = (axis: Pick<RoadmapAxis, "start" | "months">, position: number): number =>
  (position - axis.start) / axis.months;

/** Tháng tại toạ độ x (px) trong vùng thời gian rộng `width` px — kẹp trong trục. */
export function monthAtOffset(axis: Pick<RoadmapAxis, "start" | "months">, x: number, width: number): MonthIndex {
  if (width <= 0) return axis.start;
  const i = Math.floor((x / width) * axis.months);
  return axis.start + Math.min(axis.months - 1, Math.max(0, i));
}
