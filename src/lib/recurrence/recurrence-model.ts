// OGS-215 — lặp lại việc theo kỳ + khoá chống trùng (THUẦN — dùng chung server / client / test recurrence-model.test.ts).
// Khối "Lặp lại & nhắc việc" của form Tạo việc (W04): Không lặp lại · Hằng ngày · Hằng tuần (chọn nhiều thứ, mặc định T2) · Hằng tháng
// (ngày 1–28 hoặc cuối tháng) · Hằng quý · Hằng năm · Tùy chỉnh ("Mỗi {n} {ngày / tuần / tháng / năm}"); Kết thúc: Không kết thúc · Đến
// ngày · Sau số lần; Nhắc trước: Không · 15 phút · 1 giờ · 1 ngày · 3 ngày.
// Kỳ (khoá chống trùng "Nhãn|Sàn|Mã mẫu|Kỳ"): ngày YYYY-MM-DD, tuần ISO YYYY-Www (chọn nhiều thứ → thêm "-<thứ>" để mỗi ngày 1 việc),
// tháng YYYY-MM, quý YYYY-Qn, năm YYYY, tùy chỉnh YYYY-MM-DD (ngày của kỳ). Việc lặp không có mẫu: Mã mẫu = "R:<id việc gốc>".
// Ngày nghỉ (T7, CN, lễ — trừ ngày sale đôi): việc ngày không sinh; việc tuần không sinh vào ngày lễ (T7 / CN chỉ sinh khi người dùng chọn
// đúng thứ đó); việc tháng / quý / năm dời sang ngày làm việc kế tiếp, kỳ giữ nguyên. Chỉ sinh kỳ hiện tại, không bù kỳ đã qua.

import { z } from "zod";
import { addDays, isYmd, vnMinuteOfDay, vnYmd, type Ymd } from "@/lib/calendar-time";
import {
  DEFAULT_DUE_TIME,
  daysInMonth,
  diffDays,
  dueInstant,
  isDoubleSaleDay,
  isHoliday,
  isoWeekday,
  isoWeekKey,
  isWorkingDay,
  nextWorkingDay,
  ymdOf,
  type HolidaySet,
} from "@/lib/recurrence/work-calendar-model";

export const RECURRENCE_KINDS = ["none", "daily", "weekly", "monthly", "quarterly", "yearly", "custom"] as const;
export type RecurrenceKind = (typeof RECURRENCE_KINDS)[number];
export const CUSTOM_UNITS = ["day", "week", "month", "year"] as const;
export type CustomUnit = (typeof CUSTOM_UNITS)[number];
export const END_KINDS = ["never", "until", "count"] as const;
export type EndKind = (typeof END_KINDS)[number];
// OGS-369: + "30m" (form Tạo việc chung: Không nhắc / 30 phút / 1 ngày). Cột task_recurrence.remind_before varchar(4) — vừa.
export const REMIND_BEFORE = ["none", "15m", "30m", "1h", "1d", "3d"] as const;
export type RemindBefore = (typeof REMIND_BEFORE)[number];
/** Ngày trong tháng chọn được (1–28) + "last" = Ngày cuối tháng. */
export const MONTH_DAY_LAST = "last";
export const MONTH_DAYS: readonly string[] = [...Array.from({ length: 28 }, (_, i) => String(i + 1)), MONTH_DAY_LAST];
/** Thứ 1 = T2 … 7 = CN. */
export const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;

export const CUSTOM_EVERY_MAX = 365;
export const END_COUNT_MAX = 1000;

const MINUTE = 60_000;
export const REMIND_BEFORE_MS: Readonly<Record<RemindBefore, number>> = {
  none: 0,
  "15m": 15 * MINUTE,
  "30m": 30 * MINUTE,
  "1h": 60 * MINUTE,
  "1d": 24 * 60 * MINUTE,
  "3d": 3 * 24 * 60 * MINUTE,
};

/** Tiền tố Mã mẫu của việc lặp không có mẫu: "R:<id việc gốc>". */
export const RECURRENCE_CODE_PREFIX = "R:";
/** Ô trống trong khoá (nhãn / sàn không có). */
export const KEY_EMPTY = "-";

export const RECURRENCE_MSG = {
  weekdaysRequired: "Chọn ít nhất 1 thứ trong tuần",
  monthDayInvalid: "Ngày trong tháng chỉ chọn 1–28 hoặc Ngày cuối tháng",
  customInvalid: "Tùy chỉnh: nhập số lần lặp từ 1 trở lên và chọn ngày / tuần / tháng / năm",
  endDateInvalid: "Chọn ngày kết thúc lặp lại",
  endDateBeforeStart: "Ngày kết thúc lặp lại phải từ ngày bắt đầu trở đi",
  endCountInvalid: "Số lần lặp phải từ 1 tới 1000",
  duplicateInPeriod: "Đã có việc này trong kỳ",
  generatedCopy: "Việc này sinh tự động từ một việc lặp — sửa lặp lại ở việc gốc",
  fromTemplate: "Việc này sinh theo mẫu — bật tắt ở tab Vận hành sàn của nhãn",
} as const;

export interface RecurrenceRule {
  kind: Exclude<RecurrenceKind, "none">;
  weekdays: number[];
  monthDay: string | null;
  customEvery: number | null;
  customUnit: CustomUnit | null;
  endKind: EndKind;
  endDate: Ymd | null;
  endCount: number | null;
}

/** Dữ liệu khối lặp form / API gửi lên (máy chủ chuẩn hoá bằng normalizeRecurrence). */
export const recurrenceInputSchema = z.strictObject({
  kind: z.enum(RECURRENCE_KINDS),
  weekdays: z.array(z.number().int().min(1).max(7)).max(7).optional(),
  monthDay: z.string().max(4).nullish(),
  customEvery: z.number().int().nullish(),
  customUnit: z.enum(CUSTOM_UNITS).nullish(),
  endKind: z.enum(END_KINDS).optional(),
  endDate: z.string().max(10).nullish(),
  endCount: z.number().int().nullish(),
});
export type RecurrenceInput = z.infer<typeof recurrenceInputSchema>;

export type NormalizedRecurrence = { ok: true; rule: RecurrenceRule | null } | { ok: false; error: string };

/**
 * Kiểm + chuẩn hoá khối lặp. "Không lặp lại" → rule null. Hằng tuần: thứ bỏ trùng, xếp tăng, trống → lỗi. Hằng tháng: trống → ngày của
 * ngày bắt đầu (tối đa 28) — ngày 29–31 thì "Ngày cuối tháng". `start` = ngày bắt đầu của việc gốc (kiểm Đến ngày ≥ ngày bắt đầu).
 */
export function normalizeRecurrence(input: RecurrenceInput | null | undefined, start: Ymd): NormalizedRecurrence {
  if (!input || input.kind === "none") return { ok: true, rule: null };
  const kind = input.kind;
  let weekdays: number[] = [];
  let monthDay: string | null = null;
  let customEvery: number | null = null;
  let customUnit: CustomUnit | null = null;
  if (kind === "weekly") {
    weekdays = [...new Set(input.weekdays ?? [1])].filter((d) => d >= 1 && d <= 7).sort((a, b) => a - b);
    if (weekdays.length === 0) return { ok: false, error: RECURRENCE_MSG.weekdaysRequired };
  }
  if (kind === "monthly") {
    const raw = input.monthDay ?? defaultMonthDay(start);
    if (!MONTH_DAYS.includes(raw)) return { ok: false, error: RECURRENCE_MSG.monthDayInvalid };
    monthDay = raw;
  }
  if (kind === "custom") {
    const every = input.customEvery ?? 0;
    if (!input.customUnit || !Number.isInteger(every) || every < 1 || every > CUSTOM_EVERY_MAX) return { ok: false, error: RECURRENCE_MSG.customInvalid };
    customEvery = every;
    customUnit = input.customUnit;
  }
  const endKind = input.endKind ?? "never";
  let endDate: Ymd | null = null;
  let endCount: number | null = null;
  if (endKind === "until") {
    if (!isYmd(input.endDate)) return { ok: false, error: RECURRENCE_MSG.endDateInvalid };
    if (input.endDate < start) return { ok: false, error: RECURRENCE_MSG.endDateBeforeStart };
    endDate = input.endDate;
  }
  if (endKind === "count") {
    const n = input.endCount ?? 0;
    if (!Number.isInteger(n) || n < 1 || n > END_COUNT_MAX) return { ok: false, error: RECURRENCE_MSG.endCountInvalid };
    endCount = n;
  }
  return { ok: true, rule: { kind, weekdays, monthDay, customEvery, customUnit, endKind, endDate, endCount } };
}

/** Ngày trong tháng mặc định theo ngày bắt đầu: 1–28 giữ nguyên, 29–31 → "Ngày cuối tháng". */
export function defaultMonthDay(start: Ymd): string {
  const d = Number(start.slice(8, 10));
  return d >= 1 && d <= 28 ? String(d) : MONTH_DAY_LAST;
}

export function isRemindBefore(value: unknown): value is RemindBefore {
  return typeof value === "string" && (REMIND_BEFORE as readonly string[]).includes(value);
}

/** Lúc nhắc = hạn − khoảng "Nhắc trước"; Không nhắc / không có hạn → null. */
export function remindAtFor(due: Date | null, remindBefore: RemindBefore | string | null | undefined): Date | null {
  if (!due || !isRemindBefore(remindBefore) || remindBefore === "none") return null;
  return new Date(due.getTime() - REMIND_BEFORE_MS[remindBefore]);
}

/**
 * Thời điểm hạn dùng để tính "Nhắc trước": hạn có giờ → đúng giờ đó; chỉ có ngày hạn → 17:00 ngày đó (giờ hạn mặc định); không có hạn →
 * ngày bắt đầu 17:00; không có gì → null.
 */
export function remindReference(input: { deadlineAt?: Date | null; deadline?: Ymd | null; startDate?: Ymd | null }): Date | null {
  if (input.deadlineAt) return input.deadlineAt;
  const day = input.deadline ?? input.startDate ?? null;
  return day && isYmd(day) ? dueInstant(day, null) : null;
}

// ---------- Khoá chống trùng ----------

/** "Nhãn|Sàn|Mã mẫu|Kỳ" — ô trống ghi "-"; ký tự "|" trong từng phần bị bỏ (không bao giờ có trong id / mã). */
export function dedupeKey(parts: { brandId?: string | null; platform?: string | null; code: string; period: string }): string {
  const clean = (v: string | null | undefined) => (v ?? "").replace(/\|/g, "").trim() || KEY_EMPTY;
  return [clean(parts.brandId), clean(parts.platform), clean(parts.code), clean(parts.period)].join("|");
}

/** Mã mẫu của việc lặp không có mẫu. */
export function recurrenceCode(originId: string): string {
  return `${RECURRENCE_CODE_PREFIX}${originId}`;
}

export type DedupeSource =
  /** Không có khoá, hoặc khoá kỳ của chính việc gốc lặp lại → sửa lặp được ở việc này. */
  | { kind: "own" }
  /** Việc sinh tự động từ 1 việc lặp khác → sửa lặp ở việc gốc. */
  | { kind: "recurrence"; originId: string }
  /** Việc sinh / áp từ mẫu (Mã mẫu) → bật tắt ở mẫu, không đặt lặp riêng. */
  | { kind: "template"; code: string };

/** Việc này đến từ đâu theo khoá chống trùng "Nhãn|Sàn|Mã mẫu|Kỳ". */
export function dedupeSourceOf(itemId: string, key: string | null | undefined): DedupeSource {
  if (!key) return { kind: "own" };
  const code = key.split("|")[2] ?? "";
  if (code.startsWith(RECURRENCE_CODE_PREFIX)) {
    const originId = code.slice(RECURRENCE_CODE_PREFIX.length);
    return originId === itemId ? { kind: "own" } : { kind: "recurrence", originId };
  }
  return code && code !== KEY_EMPTY ? { kind: "template", code } : { kind: "own" };
}

// ---------- Kỳ ----------

function monthKey(ymd: Ymd): string {
  return ymd.slice(0, 7);
}

function quarterOf(ymd: Ymd): number {
  return Math.floor((Number(ymd.slice(5, 7)) - 1) / 3) + 1;
}

function addMonths(year: number, month: number, n: number): { year: number; month: number } {
  const idx = year * 12 + (month - 1) + n;
  return { year: Math.floor(idx / 12), month: (idx % 12) + 1 };
}

const ym = (ymd: Ymd) => ({ year: Number(ymd.slice(0, 4)), month: Number(ymd.slice(5, 7)), day: Number(ymd.slice(8, 10)) });

/** Kỳ chứa ngày `day` theo quy tắc (khoá của việc gốc / của 1 lần sinh). */
export function periodKeyFor(rule: Pick<RecurrenceRule, "kind" | "weekdays">, day: Ymd): string {
  switch (rule.kind) {
    case "daily":
    case "custom":
      return day;
    case "weekly":
      return rule.weekdays.length > 1 ? `${isoWeekKey(day)}-${isoWeekday(day)}` : isoWeekKey(day);
    case "monthly":
      return monthKey(day);
    case "quarterly":
      return `${day.slice(0, 4)}-Q${quarterOf(day)}`;
    case "yearly":
      return day.slice(0, 4);
  }
}

export interface Occurrence {
  /** Kỳ (phần cuối của khoá chống trùng). */
  periodKey: string;
  /** Ngày gốc của kỳ (ngày bắt đầu của việc sinh ra; hạn tính theo ngày này). */
  day: Ymd;
}

/** Ngày đích của 1 kỳ tháng (monthDay 1–28 / "last"). */
function monthTarget(year: number, month: number, monthDay: string | null): Ymd {
  if (monthDay === MONTH_DAY_LAST) return ymdOf(year, month, daysInMonth(year, month));
  return ymdOf(year, month, Number(monthDay ?? "1") || 1);
}

/**
 * Kỳ dời theo ngày làm việc (tháng / quý / năm / tùy chỉnh tháng-năm): ngày hiệu lực = ngày làm việc kế tiếp của ngày đích; sinh từ ngày
 * hiệu lực tới hết kỳ (dời ra ngoài kỳ thì chỉ đúng ngày hiệu lực) — có người mở OS muộn trong kỳ vẫn sinh, nhưng không bù kỳ đã qua.
 */
function shiftedHit(target: Ymd, periodEnd: Ymd, today: Ymd, holidays: HolidaySet): boolean {
  const eff = nextWorkingDay(target, holidays);
  const end = eff > periodEnd ? eff : periodEnd;
  return today >= eff && today <= end;
}

/**
 * Hôm nay có phải 1 lần sinh của quy tắc không (chỉ kỳ hiện tại — không bù). `anchor` = ngày bắt đầu của việc gốc (không sinh trước ngày
 * này). Trả kỳ + ngày gốc của kỳ; null = hôm nay không sinh.
 */
export function occurrenceOn(rule: RecurrenceRule, today: Ymd, anchor: Ymd, holidays: HolidaySet): Occurrence | null {
  if (today < anchor) return null;
  const t = ym(today);
  const a = ym(anchor);
  switch (rule.kind) {
    case "daily":
      return isWorkingDay(today, holidays) ? { periodKey: today, day: today } : null;
    case "weekly": {
      if (!rule.weekdays.includes(isoWeekday(today))) return null;
      if (isHoliday(today, holidays) && !isDoubleSaleDay(today)) return null;
      return { periodKey: periodKeyFor(rule, today), day: today };
    }
    case "monthly": {
      // Kỳ tháng này, hoặc kỳ tháng trước bị dời sang tháng này (ngày cuối tháng rơi vào ngày nghỉ).
      for (const off of [0, -1]) {
        const p = addMonths(t.year, t.month, off);
        const target = monthTarget(p.year, p.month, rule.monthDay);
        const end = ymdOf(p.year, p.month, daysInMonth(p.year, p.month));
        if (shiftedHit(target, end, today, holidays) && target >= anchor.slice(0, 8) + "01") {
          return { periodKey: `${p.year}-${String(p.month).padStart(2, "0")}`, day: nextWorkingDay(target, holidays) };
        }
      }
      return null;
    }
    case "quarterly": {
      const inQuarter = (a.month - 1) % 3;
      for (const off of [0, -3]) {
        const qStart = addMonths(t.year, Math.floor((t.month - 1) / 3) * 3 + 1, off);
        const m = addMonths(qStart.year, qStart.month, inQuarter);
        const target = ymdOf(m.year, m.month, a.day);
        const qEndMonth = addMonths(qStart.year, qStart.month, 2);
        const end = ymdOf(qEndMonth.year, qEndMonth.month, daysInMonth(qEndMonth.year, qEndMonth.month));
        if (shiftedHit(target, end, today, holidays)) return { periodKey: `${qStart.year}-Q${quarterOf(target)}`, day: nextWorkingDay(target, holidays) };
      }
      return null;
    }
    case "yearly": {
      for (const year of [t.year, t.year - 1]) {
        const target = ymdOf(year, a.month, a.day);
        if (shiftedHit(target, `${year}-12-31`, today, holidays)) return { periodKey: String(year), day: nextWorkingDay(target, holidays) };
      }
      return null;
    }
    case "custom":
      return customOccurrence(rule, today, anchor, holidays);
  }
}

function customOccurrence(rule: RecurrenceRule, today: Ymd, anchor: Ymd, holidays: HolidaySet): Occurrence | null {
  const every = Math.max(1, rule.customEvery ?? 1);
  const unit = rule.customUnit ?? "day";
  if (unit === "day" || unit === "week") {
    const step = unit === "day" ? every : every * 7;
    if (diffDays(anchor, today) % step !== 0) return null;
    const ok = unit === "day" ? isWorkingDay(today, holidays) : !isHoliday(today, holidays) || isDoubleSaleDay(today);
    return ok ? { periodKey: today, day: today } : null;
  }
  // Tháng / năm: kỳ thứ k (k chia hết cho `every`) = ngày bắt đầu + k tháng; dời theo ngày làm việc như Hằng tháng.
  const a = ym(anchor);
  const t = ym(today);
  const monthsStep = unit === "month" ? every : every * 12;
  const elapsed = (t.year - a.year) * 12 + (t.month - a.month);
  for (const back of [0, 1]) {
    const k = Math.floor(elapsed / monthsStep) * monthsStep - back * monthsStep;
    if (k < 0) continue;
    const m = addMonths(a.year, a.month, k);
    const target = ymdOf(m.year, m.month, a.day);
    const end = ymdOf(m.year, m.month, daysInMonth(m.year, m.month));
    if (shiftedHit(target, end, today, holidays)) return { periodKey: target, day: nextWorkingDay(target, holidays) };
  }
  return null;
}

/** Đã hết lặp chưa: Đến ngày → ngày của kỳ sau ngày kết thúc; Sau số lần → đã đủ số việc (việc gốc tính 1). */
export function recurrenceEnded(rule: Pick<RecurrenceRule, "endKind" | "endDate" | "endCount">, next: { day: Ymd; generatedCount: number }): boolean {
  if (rule.endKind === "until") return !!rule.endDate && next.day > rule.endDate;
  if (rule.endKind === "count") return next.generatedCount >= (rule.endCount ?? 0);
  return false;
}

/**
 * Kỳ mà CHÍNH việc gốc được tính là 1 lần sinh (khoá kỳ + đếm 1), hoặc null = việc gốc không trùng lần sinh nào (vd Hằng tuần T2 + T6 mà
 * tạo vào thứ Tư → không tính, "Sau 3 lần" vẫn ra đủ 3 việc vào T2 / T6). Ngày bắt đầu rơi vào ngày nghỉ mà kỳ của nó dời sang ngày làm
 * việc kế tiếp (Hằng tháng / quý / năm / tùy chỉnh tháng-năm) → vẫn tính kỳ đó, để không sinh thêm việc thứ hai trong cùng kỳ.
 */
export function originPeriodKey(rule: RecurrenceRule, anchor: Ymd, holidays: HolidaySet): string | null {
  const own = occurrenceOn(rule, anchor, anchor, holidays);
  if (own) return own.periodKey;
  if (isWorkingDay(anchor, holidays)) return null;
  const shifted = occurrenceOn(rule, nextWorkingDay(anchor, holidays), anchor, holidays);
  return shifted && shifted.periodKey === periodKeyFor(rule, anchor) ? shifted.periodKey : null;
}

/**
 * Quy tắc không còn kỳ nào để sinh (dùng lọc khỏi lần quét + hiện "Đã kết thúc"): Đến ngày → hôm nay đã qua ngày kết thúc; Sau số lần →
 * đã đủ số việc.
 */
export function recurrenceExhausted(rule: Pick<RecurrenceRule, "endKind" | "endDate" | "endCount">, state: { today: Ymd; generatedCount: number }): boolean {
  if (rule.endKind === "until") return !!rule.endDate && state.today > rule.endDate;
  if (rule.endKind === "count") return state.generatedCount >= (rule.endCount ?? 0);
  return false;
}

/**
 * Lùi bao nhiêu ngày khi lọc quy tắc "Đến ngày" ở lần quét: kỳ tháng / quý / năm dời qua ngày nghỉ dài (Tết) có thể sinh SAU ngày kết thúc
 * mà ngày gốc của kỳ vẫn trước đó — giữ quy tắc thêm 1 tháng, recurrenceEnded kiểm chính xác từng kỳ.
 */
export const UNTIL_GRACE_DAYS = 31;

// ---------- Chép ngày của việc gốc sang việc mới ----------

export interface OriginDates {
  /** Ngày bắt đầu của việc gốc (ngày neo của quy tắc). */
  anchor: Ymd;
  deadline: Ymd | null;
  deadlineAt: Date | null;
}

export interface CopyDates {
  startDate: Ymd;
  deadline: Ymd | null;
  deadlineAt: Date | null;
}

/**
 * Ngày của việc sinh ra cho kỳ có ngày gốc `day`: Ngày làm = `day`; hạn giữ khoảng cách hạn − ngày bắt đầu của việc gốc (việc gốc hạn
 * cùng ngày → hạn = ngày của kỳ). OGS-335: bản sao LUÔN có hạn có giờ — giờ hạn của việc gốc (giờ VN), việc gốc không có giờ → 17:00
 * (giờ hạn mặc định OGS-215); việc gốc không có hạn → hạn = ngày của kỳ 17:00 (để hiện đúng ô ngày trên Lịch tuần / Việc của tôi).
 */
export function copyDates(origin: OriginDates, day: Ymd): CopyDates {
  const originDeadline = origin.deadline ?? (origin.deadlineAt ? vnYmd(origin.deadlineAt) : null);
  const deadline = originDeadline ? addDays(day, Math.max(0, diffDays(origin.anchor, originDeadline))) : day;
  const deadlineAt = origin.deadlineAt
    ? new Date(dueInstant(deadline, "00:00").getTime() + vnMinuteOfDay(origin.deadlineAt) * MINUTE)
    : dueInstant(deadline, DEFAULT_DUE_TIME);
  return { startDate: day, deadline, deadlineAt };
}

/**
 * OGS-335 — hạn của việc lặp tạo từ Quick Add / ô thêm việc trong dự án: ngày đã chọn (trống / sai dạng → hôm nay) lúc 17:00. Việc gốc có
 * hạn ngay từ lần tạo nên hiện ở ô ngày đó trên Lịch tuần, không rơi vào "Chưa có hạn".
 */
export function recurringStartDue(date: string | null | undefined, today: Ymd): { deadline: Ymd; deadlineAt: Date } {
  const day = isYmd(date) ? date : today;
  return { deadline: day, deadlineAt: dueInstant(day, DEFAULT_DUE_TIME) };
}

/** Trạng thái quy tắc đang lưu (kỳ gần nhất đã sinh + số việc đã có). */
export interface RecurrenceState {
  lastPeriodKey: string | null;
  generatedCount: number;
}

export interface RecurringCopyPlan {
  periodKey: string;
  /** Khoá chống trùng "Nhãn|-|R:<id gốc>|Kỳ" — UNIQUE trong DB: 2 lần quét cùng kỳ ra cùng khoá → chỉ 1 việc. */
  dedupeKey: string;
  dates: CopyDates;
}

/**
 * Lần quét hôm nay có sinh bản sao cho việc gốc không (THUẦN — hàm sinh kỳ generateRecurringTasks gọi): null = không sinh (hôm nay không
 * phải 1 lần sinh / kỳ này đã sinh / đã hết lặp). Chạy lại cùng ngày sau khi đã ghi kỳ → null; 2 lần quét song song → cùng dedupeKey.
 */
export function planRecurringCopy(input: {
  rule: RecurrenceRule;
  today: Ymd;
  holidays: HolidaySet;
  origin: { id: string; brandId: string | null; startDate: Ymd | null; deadline: Ymd | null; deadlineAt: Date | null; createdAt: Date };
  state: RecurrenceState;
}): RecurringCopyPlan | null {
  const { rule, origin, state } = input;
  const anchor = anchorOf({ startDate: origin.startDate, deadline: origin.deadline, createdAt: origin.createdAt });
  const occ = occurrenceOn(rule, input.today, anchor, input.holidays);
  if (!occ || occ.periodKey === state.lastPeriodKey) return null;
  if (recurrenceEnded(rule, { day: occ.day, generatedCount: state.generatedCount })) return null;
  return {
    periodKey: occ.periodKey,
    dedupeKey: dedupeKey({ brandId: origin.brandId, platform: null, code: recurrenceCode(origin.id), period: occ.periodKey }),
    dates: copyDates({ anchor, deadline: origin.deadline, deadlineAt: origin.deadlineAt }, occ.day),
  };
}

/** Ngày neo của việc gốc: Ngày làm → ngày hạn → ngày tạo (giờ VN). */
export function anchorOf(input: { startDate: Ymd | null; deadline: Ymd | null; createdAt: Date }): Ymd {
  return input.startDate ?? input.deadline ?? vnYmd(input.createdAt);
}
