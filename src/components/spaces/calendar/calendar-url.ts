import { isYmd, type Ymd } from "@/lib/calendar-time";

// Trạng thái lịch trên URL (chia sẻ được): ?date=YYYY-MM-DD&person=<userId> — xem theo TUẦN, lịch của 1 người.
// Không có person = lịch của tôi.
// Link cũ vẫn mở đúng: ?people=a,b → người đầu tiên · people=all|none, who=me|all → tôi · who=<id> → người đó ·
// ?week=YYYY-MM-DD → date · ?view= bị bỏ qua. Client ghi lại URL (replaceState) theo dạng mới.
// File thường (không "use client") → server page lẫn client dùng chung.

const MIN_YEAR = 2000;
const MAX_YEAR = 2100;
const MAX_ID_LENGTH = 40;
/** Giá trị đặc biệt của link cũ (?people= / ?who=) → mở lịch của tôi. */
const LEGACY_ME_VALUES = new Set(["", "me", "all", "none"]);
/** Tham số cũ — xoá khỏi URL khi ghi lại. */
const LEGACY_PARAMS = ["week", "who", "view", "people"] as const;

export interface CalendarUrlState {
  date: Ymd;
  /** Người được yêu cầu trên URL (CHƯA đối chiếu thành viên space) — null = tôi. */
  person: string | null;
}

type ParamValue = string | string[] | undefined;
export type CalendarSearchParams = Partial<Record<"view" | "date" | "person" | "people" | "week" | "who", ParamValue>>;

function first(value: ParamValue): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function validDate(raw: string | undefined): Ymd | null {
  if (!raw || !isYmd(raw)) return null;
  const year = Number(raw.slice(0, 4));
  return year >= MIN_YEAR && year <= MAX_YEAR ? raw : null;
}

function validId(raw: string): boolean {
  return raw.length > 0 && raw.length <= MAX_ID_LENGTH && /^[\w-]+$/.test(raw);
}

/** 1 id người từ giá trị thô (person / người đầu của people / who) — giá trị "tôi" hoặc hỏng → null. */
function personFrom(raw: string | undefined): string | null {
  const value = raw?.split(",").map((part) => part.trim()).find(Boolean) ?? "";
  if (LEGACY_ME_VALUES.has(value)) return null;
  return validId(value) ? value : null;
}

/** Đọc trạng thái lịch từ searchParams (kể cả link cũ ?people= / ?week=&who=). */
export function parseCalendarParams(params: CalendarSearchParams, today: Ymd): CalendarUrlState {
  const date = validDate(first(params.date)) ?? validDate(first(params.week)) ?? today;
  const person = first(params.person) ?? first(params.people) ?? first(params.who);
  return { date, person: personFrom(person) };
}

/** Ghi trạng thái lên URL hiện tại: bỏ giá trị mặc định (tuần này, lịch của tôi) + tham số cũ. */
export function writeCalendarUrl(href: string, state: { date: Ymd; today: Ymd; person: string; meId: string }): URL {
  const url = new URL(href);
  for (const legacy of LEGACY_PARAMS) url.searchParams.delete(legacy);
  if (state.date === state.today) url.searchParams.delete("date");
  else url.searchParams.set("date", state.date);
  if (state.person === state.meId) url.searchParams.delete("person");
  else url.searchParams.set("person", state.person);
  return url;
}
