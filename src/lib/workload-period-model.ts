import { addDays, calendarWeekStart, isYmd, type Ymd } from "@/lib/calendar-time";

// OGS-316 — kỳ của Workload theo PIC (Việc của tôi → chế độ Workload). THUẦN, không db, dùng được ở client (test: workload-model.test.ts).
//  - Tuần = Thứ Hai → Chủ Nhật, giờ VN. Tháng = tháng dương lịch. Mặc định: tuần hiện tại.
//  - Kỳ chỉ áp cho % đúng hạn (Deadline gốc trong kỳ); Đang mở / Quá hạn / Chờ duyệt là số hiện tại (src/lib/workload-model.ts).
//  - URL: ?wlp=week|month&wld=<ngày đầu kỳ> (tuần hiện tại thì bỏ cả hai cho URL gọn).

export type WorkloadPeriodKind = "week" | "month";
export const WORKLOAD_PERIOD_KINDS: readonly WorkloadPeriodKind[] = ["week", "month"];

export interface WorkloadPeriod {
  kind: WorkloadPeriodKind;
  /** Ngày đầu kỳ (Thứ Hai / ngày 1), giờ VN. */
  start: Ymd;
  /** Ngày cuối kỳ (Chủ Nhật / ngày cuối tháng), giờ VN. */
  end: Ymd;
}

export const isWorkloadPeriodKind = (v: unknown): v is WorkloadPeriodKind =>
  typeof v === "string" && (WORKLOAD_PERIOD_KINDS as readonly string[]).includes(v);

const monthStartOf = (ymd: Ymd): Ymd => `${ymd.slice(0, 7)}-01`;

function nextMonthStart(start: Ymd): Ymd {
  const [y, m] = start.split("-").map(Number);
  return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
}

function prevMonthStart(start: Ymd): Ymd {
  const [y, m] = start.split("-").map(Number);
  return m === 1 ? `${y - 1}-12-01` : `${y}-${String(m - 1).padStart(2, "0")}-01`;
}

/** Kỳ (tuần / tháng) chứa ngày `ymd`. */
export function workloadPeriodOf(kind: WorkloadPeriodKind, ymd: Ymd): WorkloadPeriod {
  if (kind === "week") {
    const start = calendarWeekStart(ymd);
    return { kind, start, end: addDays(start, 6) };
  }
  const start = monthStartOf(ymd);
  return { kind, start, end: addDays(nextMonthStart(start), -1) };
}

/** Kỳ trước (‹, dir = -1) / sau (›, dir = 1). */
export function shiftWorkloadPeriod(period: WorkloadPeriod, dir: -1 | 1): WorkloadPeriod {
  if (period.kind === "week") return workloadPeriodOf("week", addDays(period.start, dir * 7));
  return workloadPeriodOf("month", dir === 1 ? nextMonthStart(period.start) : prevMonthStart(period.start));
}

/** Đổi Tuần ↔ Tháng: giữ mốc — kỳ hiện tại chứa hôm nay thì sang kỳ chứa hôm nay, không thì sang kỳ chứa ngày đầu kỳ đang xem. */
export function switchWorkloadPeriodKind(period: WorkloadPeriod, kind: WorkloadPeriodKind, today: Ymd): WorkloadPeriod {
  if (kind === period.kind) return period;
  const anchor = today >= period.start && today <= period.end ? today : period.start;
  return workloadPeriodOf(kind, anchor);
}

/** Kỳ mặc định: tuần hiện tại. */
export const defaultWorkloadPeriod = (today: Ymd): WorkloadPeriod => workloadPeriodOf("week", today);

/** Ngày có nằm trong kỳ không (so chuỗi "YYYY-MM-DD"). */
export const ymdInWorkloadPeriod = (ymd: Ymd, period: Pick<WorkloadPeriod, "start" | "end">): boolean => ymd >= period.start && ymd <= period.end;

const dm = (ymd: Ymd) => `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}`;

/**
 * Nhãn kỳ: Tuần → "22–28/12/2026" (cùng tháng) · "29/12/2026–04/01/2027" (khác năm) · "24/11–30/11/2026" (khác tháng). Tháng → tháng + năm
 * (giao diện ghép chữ "Tháng {month}/{year}").
 */
export function workloadPeriodLabel(period: WorkloadPeriod): { kind: "week"; text: string } | { kind: "month"; month: number; year: number } {
  if (period.kind === "month") return { kind: "month", month: Number(period.start.slice(5, 7)), year: Number(period.start.slice(0, 4)) };
  const { start, end } = period;
  const sy = start.slice(0, 4);
  const ey = end.slice(0, 4);
  if (sy !== ey) return { kind: "week", text: `${dm(start)}/${sy}–${dm(end)}/${ey}` };
  if (start.slice(5, 7) !== end.slice(5, 7)) return { kind: "week", text: `${dm(start)}–${dm(end)}/${ey}` };
  return { kind: "week", text: `${start.slice(8, 10)}–${dm(end)}/${ey}` };
}

type Get = (name: string) => string | null | undefined;

/** Đọc kỳ từ URL (?wlp=&wld=). Thiếu / lạ → tuần hiện tại. Ngày bất kỳ trong kỳ đều được (chuẩn về ngày đầu kỳ). */
export function workloadPeriodFromParams(get: Get, today: Ymd): WorkloadPeriod {
  const kind = get("wlp");
  const date = get("wld");
  const k: WorkloadPeriodKind = isWorkloadPeriodKind(kind) ? kind : "week";
  return workloadPeriodOf(k, isYmd(date) ? date : today);
}

/** Ghi kỳ vào URL (giữ tham số khác). Tuần hiện tại → bỏ khoá. */
export function writeWorkloadPeriodParams(params: URLSearchParams, period: WorkloadPeriod, today: Ymd): URLSearchParams {
  const next = new URLSearchParams(params);
  const isDefault = period.kind === "week" && period.start === calendarWeekStart(today);
  if (isDefault) {
    next.delete("wlp");
    next.delete("wld");
  } else {
    next.set("wlp", period.kind);
    next.set("wld", period.start);
  }
  return next;
}
