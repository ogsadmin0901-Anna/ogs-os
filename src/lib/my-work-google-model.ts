import { addDays, type Ymd } from "@/lib/calendar-time";
import { addMonths, monthStart } from "@/lib/calendar-month";
import type { GoogleCalendarEvent, GoogleCalendarRead } from "@/lib/calendar-w14/calendar-w14-model";

// OGS-350 — họp Google Calendar trên trang Công việc V3 (máy tính): chấm lịch nhỏ · khối "Lịch ngày đã chọn" · chip trong chế độ Lịch
// Ngày / Tuần / Tháng. THUẦN (client + test my-work-google-model.test.ts).
//  - Đọc theo TỪNG THÁNG qua getGoogleCalendarEvents (phần đọc của Lịch W14 — đã bỏ sự kiện OS tự đẩy sang, cache 5 phút / người): kỳ
//    đang xem (tuần qua 2 tháng → 2 tháng) + tháng của lịch nhỏ. Mỗi tháng chỉ lấy phần ngày trong tháng đó → ghép nhiều tháng không trùng.
//  - Họp kéo nhiều ngày hiện ở mọi ngày (ngày đầu "Từ 10:00", giữa "Cả ngày", cuối "Đến 11:00"); họp cả ngày ghi "Cả ngày".
//  - Trong 1 ngày: họp cả ngày trước, rồi theo giờ bắt đầu; cùng giờ → theo tên.
//  - Trạng thái gộp: chưa bật / chưa kết nối / hết hạn → nhắc kết nối (không có chip); lỗi 1 tháng → dòng báo lỗi, tháng đọc được vẫn hiện.

/** Phần của họp trong 1 ngày: cả họp trong ngày · ngày đầu · ngày giữa · ngày cuối của họp kéo nhiều ngày. */
export type GoogleDayPart = "single" | "start" | "middle" | "end";

/** 1 họp Google trong 1 ngày (họp kéo nhiều ngày → mỗi ngày 1 mục). */
export interface GoogleDayEvent {
  /** Khoá duy nhất trong ngày: id sự kiện + ngày. */
  key: string;
  id: string;
  day: Ymd;
  title: string;
  link: string | null;
  part: GoogleDayPart;
  /** Cả ngày (sự kiện cả ngày, hoặc ngày giữa của họp có giờ kéo nhiều ngày). */
  allDay: boolean;
  /** "HH:mm" bắt đầu trong ngày (null = cả ngày / ngày cuối). */
  time: string | null;
  /** "HH:mm" kết thúc trong ngày (null = không rõ / chưa kết thúc trong ngày). */
  endTime: string | null;
}

export interface DayRangeYmd {
  start: Ymd;
  end: Ymd;
}

/** Tách 1 sự kiện thành các mục theo ngày, chỉ giữ ngày trong [range.start, range.end]. */
export function splitGoogleEvent(event: GoogleCalendarEvent, range: DayRangeYmd): GoogleDayEvent[] {
  const last = event.endDay && event.endDay > event.day ? event.endDay : event.day;
  const from = event.day > range.start ? event.day : range.start;
  const to = last < range.end ? last : range.end;
  const out: GoogleDayEvent[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) {
    const base = { key: `${event.id}:${day}`, id: event.id, day, title: event.title, link: event.link };
    if (last === event.day) {
      out.push({ ...base, part: "single", allDay: event.time === null, time: event.time, endTime: event.endTime });
    } else if (event.time === null) {
      // Cả ngày kéo nhiều ngày: ngày nào cũng "Cả ngày".
      out.push({ ...base, part: day === event.day ? "start" : day === last ? "end" : "middle", allDay: true, time: null, endTime: null });
    } else if (day === event.day) {
      out.push({ ...base, part: "start", allDay: false, time: event.time, endTime: null });
    } else if (day === last) {
      out.push({ ...base, part: "end", allDay: false, time: null, endTime: event.endClock ?? null });
    } else {
      out.push({ ...base, part: "middle", allDay: true, time: null, endTime: null });
    }
  }
  return out;
}

/** Thứ tự trong ngày: cả ngày → ngày cuối (kết thúc sớm) → theo giờ bắt đầu → tên. */
export function compareGoogleDayEvents(a: GoogleDayEvent, b: GoogleDayEvent): number {
  const rank = (e: GoogleDayEvent) => (e.allDay ? 0 : e.time === null ? 1 : 2);
  const r = rank(a) - rank(b);
  if (r !== 0) return r;
  const ta = a.time ?? a.endTime ?? "";
  const tb = b.time ?? b.endTime ?? "";
  if (ta !== tb) return ta < tb ? -1 : 1;
  return a.title.localeCompare(b.title, "vi");
}

/** Họp theo ngày trong [range] (đã sắp). Trùng id + ngày (2 tháng cùng trả 1 họp) → giữ 1. */
export function googleByDay(events: readonly GoogleCalendarEvent[], range: DayRangeYmd): Map<Ymd, GoogleDayEvent[]> {
  const out = new Map<Ymd, GoogleDayEvent[]>();
  const seen = new Set<string>();
  for (const event of events) {
    for (const piece of splitGoogleEvent(event, range)) {
      if (seen.has(piece.key)) continue;
      seen.add(piece.key);
      const list = out.get(piece.day);
      if (list) list.push(piece);
      else out.set(piece.day, [piece]);
    }
  }
  for (const list of out.values()) list.sort(compareGoogleDayEvents);
  return out;
}

// ---------- Đọc theo tháng ----------

/** Khoảng ngày của 1 tháng (ngày 1 → ngày cuối). */
export function monthSpan(month: Ymd): DayRangeYmd {
  const start = monthStart(month);
  return { start, end: addDays(addMonths(start, 1), -1) };
}

/** Các tháng (ngày 1) phủ [range] + các ngày lẻ thêm vào (lịch nhỏ, ngày đã chọn) — không trùng, theo thứ tự. */
export function monthsToLoad(range: DayRangeYmd, extraDays: readonly Ymd[] = []): Ymd[] {
  const set = new Set<Ymd>();
  for (let m = monthStart(range.start); m <= range.end; m = addMonths(m, 1)) set.add(m);
  for (const day of extraDays) set.add(monthStart(day));
  return [...set].sort();
}

/** Trạng thái đọc 1 tháng phía trình duyệt. */
export type GoogleMonthState = { status: "loading" } | GoogleCalendarRead;

/** Trạng thái gộp để vẽ: đang tải · có họp (kèm cờ lỗi một phần) · cần kết nối · chưa bật · lỗi. */
export type GoogleView =
  | { status: "loading" }
  /** OGS-372: `meetingReconnect` = cần kết nối lại để đồng bộ lịch "OGS Meeting". */
  | { status: "ok"; error: string | null; meetingReconnect?: true }
  | { status: "disconnected" }
  | { status: "reconnect" }
  | { status: "not-configured" }
  | { status: "error"; message: string };

/**
 * Gộp trạng thái các tháng đang cần + lấy họp của mọi tháng đọc được (mỗi tháng chỉ phần ngày trong tháng đó). Thứ tự ưu tiên: chưa bật
 * → hết hạn → chưa kết nối → (mọi tháng lỗi) lỗi → còn tháng đang tải → có họp (lỗi một phần ghi vào `error`).
 */
export function combineGoogleMonths(months: readonly Ymd[], states: ReadonlyMap<Ymd, GoogleMonthState>): { view: GoogleView; events: GoogleCalendarEvent[] } {
  const list = months.map((m) => ({ month: m, state: states.get(m) ?? ({ status: "loading" } as const) }));
  const has = (status: GoogleMonthState["status"]) => list.some((x) => x.state.status === status);
  if (has("not-configured")) return { view: { status: "not-configured" }, events: [] };
  if (has("reconnect")) return { view: { status: "reconnect" }, events: [] };
  if (has("disconnected")) return { view: { status: "disconnected" }, events: [] };
  const events: GoogleCalendarEvent[] = [];
  let error: string | null = null;
  for (const { state } of list) {
    if (state.status === "ok") events.push(...state.events);
    else if (state.status === "error") error = state.message;
  }
  if (list.length > 0 && list.every((x) => x.state.status === "error")) return { view: { status: "error", message: error ?? "" }, events: [] };
  if (has("loading")) return { view: { status: "loading" }, events };
  const reconnect = list.some((x) => (x.state.status === "ok" || x.state.status === "error") && x.state.meetingReconnect === true);
  return { view: { status: "ok", error, ...(reconnect ? { meetingReconnect: true as const } : {}) }, events };
}

/** Ngày có họp (cho chấm lịch nhỏ) trong [range]. */
export function googleMarkedDays(byDay: ReadonlyMap<Ymd, readonly GoogleDayEvent[]>, range: DayRangeYmd): Set<Ymd> {
  const out = new Set<Ymd>();
  for (const [day, list] of byDay) if (list.length > 0 && day >= range.start && day <= range.end) out.add(day);
  return out;
}

// ---------- Link /calendar cũ (máy tính) ----------

/**
 * OGS-350: link cũ của tab Lịch W14 (/calendar, ?date=, ?view=week, ?view=board|items, /spaces/:id/calendar → /calendar) trên máy tính →
 * trang Công việc ở chế độ Lịch, giữ ngày (thiếu / sai → hôm nay) và Tháng / Tuần.
 */
export function workCalendarHref(input: { view: "calendar" | "week"; date: Ymd | null; today: Ymd }): string {
  const params = new URLSearchParams({ view: "tasks", plan: input.view === "week" ? "week" : "month", date: input.date ?? input.today, mode: "calendar" });
  return `/calendar?${params.toString()}`;
}
