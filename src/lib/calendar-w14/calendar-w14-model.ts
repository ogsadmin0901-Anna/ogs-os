import type { WorkItemStatus } from "@prisma/client";
import { addDays, calendarWeekStart, isYmd, vnMinuteOfDay, vnYmd, type Ymd } from "@/lib/calendar-time";
import { daysInMonth, monthStart } from "@/lib/calendar-month";
import type { MyWorkEntry, MyWorkScope } from "@/lib/my-work-types";
import type { AppLocale } from "@/i18n/locale";
import type { MeetingStatusValue } from "@/lib/meetings/meeting-model";

// OGS-208 — trang Lịch V6.3 (W14): 4 tab Tháng · Tuần · Board · Việc đọc CÙNG dữ liệu với màn Công việc (không bản sao việc).
// THUẦN (client + server dùng chung), test: calendar-w14-model.test.ts. Luật (spec mục 5–7):
//  - Mục lịch dựng lúc đọc: Việc / Việc con (hạn — giờ VN), Sự kiện OS (form W30 = TimeBlock), Live (ca live = TimeBlock isLiveShift),
//    Sự kiện Google (chỉ đọc, không lưu DB).
//  - Thanh lọc Năm · Tháng · PIC (Từ ngày / Đến ngày trong "Tuỳ chọn" — OGS-229) áp cho cả 4 tab; chọn tháng → Từ / Đến về đầu / cuối tháng.
//  - Màu nhân sự (OGS-229, thay luật "theo mã, 12 màu" của OGS-208): cấp theo danh sách PIC đã bỏ bot, xếp theo ngày tạo tài khoản —
//    không trùng, không đổi khi đổi tháng, không lưu cột màu. Bot (vai Agent) ẩn ở Tháng / Tuần / chú thích trừ khi PIC chọn đúng bot.
//  - Board: đúng 5 cột Cần làm · Đang làm · Chờ duyệt · Hoàn thành · Tạm hoãn; chỉ Việc / Việc con, không Đã hủy, không Sự kiện / Live.
//  - OGS-239: mở mặc định phạm vi "Của tôi" (cùng luật với Việc của tôi — Người làm hoặc Người tạo là tôi); Team / Toàn công ty chọn ở ô
//    phạm vi (chỉ hiện khi có hơn 1 phạm vi). Việc Hoàn thành / Đã huỷ hiện tên gạch ngang ở Tháng, Tuần (entryClosed) — Board không gạch.

/** Từ / Đến tối đa (ngày, tính cả 2 đầu) — chặn truy vấn quá rộng. */
export const CALENDAR_W14_MAX_DAYS = 93;

export type CalendarW14Kind = "task" | "subtask" | "event" | "live";
export type CalendarW14Source = "os" | "google";

export interface CalendarW14Person {
  id: string;
  name: string;
  avatarUrl?: string | null;
}

/** 1 lựa chọn ô PIC: kèm ngày tạo tài khoản (ISO — thứ tự cấp màu) và cờ bot (vai Agent). */
export interface CalendarW14PicPerson extends CalendarW14Person {
  createdAt: string;
  isBot: boolean;
}

/** Sự kiện OS (TimeBlock không gắn việc) hoặc ca live (TimeBlock isLiveShift) — server đã ẩn nội dung người xem không được thấy. */
export interface CalendarOsEvent {
  id: string;
  title: string;
  notes: string | null;
  /** ISO instant. */
  startAt: string;
  /** ISO instant. */
  endAt: string;
  /** Chủ lịch (PIC). */
  owner: CalendarW14Person;
  attendees: CalendarW14Person[];
  isLive: boolean;
  /** Người xem sửa được (server quyết — người tạo / chủ lịch / người xếp lịch hộ). */
  canEdit: boolean;
  /** OGS-371: sự kiện là cuộc họp → bấm mở chi tiết cuộc họp (RSVP, sửa / hủy của người chủ trì). Thiếu / null = sự kiện thường. */
  meeting?: { status: MeetingStatusValue } | null;
}

/** Sự kiện trên Google Calendar của CHÍNH người xem (chỉ đọc). */
export interface GoogleCalendarEvent {
  id: string;
  title: string;
  /** Ngày bắt đầu theo giờ VN. */
  day: Ymd;
  /** "HH:mm" giờ VN — null = cả ngày. */
  time: string | null;
  endTime: string | null;
  /** Link mở sự kiện trên Google (htmlLink). */
  link: string | null;
  /** OGS-350: ngày cuối (tính cả ngày đó) khi sự kiện kéo nhiều ngày — thiếu = 1 ngày. */
  endDay?: Ymd;
  /** OGS-350: "HH:mm" giờ kết thúc ở ngày cuối (sự kiện có giờ kéo nhiều ngày). */
  endClock?: string;
}

/** Kết quả đọc Google Calendar của người xem. */
export type GoogleCalendarRead =
  | { status: "not-configured" }
  | { status: "disconnected" }
  /** Token hết hạn / bị thu hồi → phải kết nối lại; không có mục G. */
  | { status: "reconnect" }
  | { status: "error"; email: string; message: string; meetingReconnect?: boolean }
  /** OGS-372: `meetingReconnect` = đã kết nối nhưng cần kết nối lại để đồng bộ lịch "OGS Meeting" (thiếu quyền mới). */
  | { status: "ok"; email: string; fetchedAt: string; events: GoogleCalendarEvent[]; meetingReconnect?: boolean };

/** Dữ liệu OS của trang Lịch trong [from, to]. */
export interface CalendarW14Data {
  from: Ymd;
  to: Ymd;
  /** Phạm vi đang xem (OGS-239 — mặc định "Của tôi"). */
  scope: MyWorkScope;
  /** Phạm vi người xem được chọn (Của tôi luôn có; Team / Toàn công ty theo quyền). */
  scopes: MyWorkScope[];
  me: CalendarW14Person;
  /** Danh sách lọc PIC — chỉ người mình được xem (server quyết theo phạm vi Công việc); người thật trước, bot (vai Agent) cuối. */
  people: CalendarW14PicPerson[];
  /** Mã mọi tài khoản bot (vai Agent) — ẩn mục của bot ở Tháng / Tuần / chú thích (kể cả bot ngoài danh sách PIC). */
  botIds: string[];
  /** Mọi người dùng đang hoạt động — chọn Người tham dự ở form W30. */
  attendeeOptions: CalendarW14Person[];
  /** Việc / Việc con có hạn trong khoảng — cùng bản ghi màn Công việc. */
  tasks: MyWorkEntry[];
  /** Khoá "item:<id>" / "subtask:<id>" người xem đổi được trạng thái (gợi ý cho Board — máy chủ vẫn kiểm). */
  editableKeys: string[];
  events: CalendarOsEvent[];
  /** Mở việc bằng trang chỉ xem /all-work/<id> (Toàn công ty, người xem không phải Admin hệ thống). */
  readOnlyOpen: boolean;
  capped: boolean;
  loadedAt: string;
}

/** 1 mục trên lịch (dựng lúc đọc). */
export interface CalendarW14Entry {
  /** "task:<id>" · "subtask:<id>" · "event:<id>" · "live:<id>" · "google:<id>". */
  key: string;
  kind: CalendarW14Kind;
  source: CalendarW14Source;
  id: string;
  day: Ymd;
  /** "HH:mm" giờ VN — null = không có giờ (hạn cả ngày / sự kiện cả ngày). */
  time: string | null;
  endTime: string | null;
  title: string;
  /** PIC (người làm / chủ lịch); Google = người xem. */
  pic: CalendarW14Person | null;
  /** Người khớp lọc PIC: PIC + người tham dự. */
  personIds: string[];
  /** Sự kiện / Live / Google không có trạng thái. */
  status: WorkItemStatus | null;
  /** Google: link mở sự kiện. */
  link: string | null;
  /** OGS-371: mục là cuộc họp (nhãn Họp; Đã hủy → gạch ngang). Thiếu = không phải cuộc họp. */
  meetingStatus?: MeetingStatusValue;
}

/** Mục Việc / Việc con đã đóng (Hoàn thành / Đã huỷ) → tên gạch ngang ở Tháng / Tuần (OGS-239). Sự kiện / Live / Google không có trạng thái. */
export const entryClosed = (entry: Pick<CalendarW14Entry, "status"> & { meetingStatus?: MeetingStatusValue }): boolean =>
  entry.status === "DONE" || entry.status === "CANCELLED" || entry.meetingStatus === "CANCELLED";

// ---------- Khoảng ngày ----------

export interface DayRange {
  from: Ymd;
  to: Ymd;
}

/** Tháng "YYYY-MM" của 1 ngày. */
export const monthKeyOf = (ymd: Ymd): string => ymd.slice(0, 7);

/** Ngày đầu / cuối của tháng chứa `ymd`. */
export function monthRange(ymd: Ymd): DayRange {
  const from = monthStart(ymd);
  const [y, m] = from.split("-").map(Number);
  return { from, to: `${from.slice(0, 8)}${String(daysInMonth(y, m)).padStart(2, "0")}` };
}

/** Số ngày của khoảng (tính cả 2 đầu). */
export function rangeDays(range: DayRange): number {
  return Math.round((Date.parse(`${range.to}T00:00:00Z`) - Date.parse(`${range.from}T00:00:00Z`)) / 86_400_000) + 1;
}

/** Lỗi khoảng Từ / Đến (khoá i18n) — null = hợp lệ. */
export function rangeError(range: DayRange): "invalid" | "order" | "tooLong" | null {
  if (!isYmd(range.from) || !isYmd(range.to)) return "invalid";
  if (range.from > range.to) return "order";
  if (rangeDays(range) > CALENDAR_W14_MAX_DAYS) return "tooLong";
  return null;
}

export const inRange = (day: Ymd, range: DayRange): boolean => day >= range.from && day <= range.to;

// ---------- Màu nhân sự (OGS-229: cấp theo danh sách PIC, không trùng) ----------

export interface PersonColor {
  /** Viền / chấm / thanh màu. */
  solid: string;
  /** Nền nhạt cùng màu. */
  soft: string;
}

/** 12 màu dùng trước (thứ tự cố định — đổi thứ tự = đổi màu mọi người). Quá 12 người → sinh thêm theo HSL (personPalette). */
export const PERSON_COLORS: readonly PersonColor[] = [
  { solid: "#7c3aed", soft: "#f3e8ff" },
  { solid: "#2563eb", soft: "#dbeafe" },
  { solid: "#ea580c", soft: "#ffedd5" },
  { solid: "#16a34a", soft: "#dcfce7" },
  { solid: "#db2777", soft: "#fce7f3" },
  { solid: "#0d9488", soft: "#ccfbf1" },
  { solid: "#ca8a04", soft: "#fef9c3" },
  { solid: "#4f46e5", soft: "#e0e7ff" },
  { solid: "#dc2626", soft: "#fee2e2" },
  { solid: "#0891b2", soft: "#cffafe" },
  { solid: "#65a30d", soft: "#ecfccb" },
  { solid: "#9333ea", soft: "#fae8ff" },
];

/** Màu của sự kiện Google (chữ G) — xám trung tính, không lẫn với màu nhân sự. */
export const GOOGLE_COLOR: PersonColor = { solid: "#475569", soft: "#f1f5f9" };

/** n màu HSL cách đều sắc độ (độ sáng `light` để 2 dãy sinh thêm không trùng nhau). */
function hslSeries(n: number, light: number, offset: number): PersonColor[] {
  return Array.from({ length: n }, (_, i) => {
    const hue = Math.round(((offset + (i * 360) / n) % 360) * 10) / 10;
    return { solid: `hsl(${hue} 65% ${light}%)`, soft: `hsl(${hue} 85% 93%)` };
  });
}

/** Bảng màu đủ cho `count` người: 12 màu sẵn trước, thiếu thì sinh thêm theo HSL cách đều sắc độ. Các màu luôn khác nhau. */
export function personPalette(count: number): PersonColor[] {
  const n = Math.max(0, Math.floor(count));
  if (n <= PERSON_COLORS.length) return PERSON_COLORS.slice(0, n);
  return [...PERSON_COLORS, ...hslSeries(n - PERSON_COLORS.length, 42, 15)];
}

/** Người trong danh sách cấp màu: ngày tạo tài khoản (ISO) + cờ bot (vai Agent — User.role SYSTEM). */
export interface ColorPerson {
  id: string;
  createdAt?: string | null;
  isBot?: boolean;
}

/** Màu đã cấp theo mã người — dùng chung cho lưới, danh sách ngày, chú thích. */
export type PersonColors = ReadonlyMap<string, PersonColor>;

const byCreated = (a: ColorPerson, b: ColorPerson) => {
  const ac = a.createdAt ?? "";
  const bc = b.createdAt ?? "";
  if (ac !== bc) return ac < bc ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
};

/**
 * Cấp màu (spec OGS-229 mục 6): danh sách PIC của bộ lọc bỏ bot, xếp cố định theo ngày tạo tài khoản (cùng ngày → theo id), người thứ i
 * nhận màu thứ i của personPalette. Màu chỉ phụ thuộc danh sách PIC (không theo người đang hiện) → đổi tháng không đổi màu; người mới tạo
 * nhận màu cuối. Bot và người có mục nhưng ngoài danh sách (`extraIds`, vd tài khoản đã khoá) nhận màu từ dãy HSL riêng (độ sáng khác)
 * → không trùng ai và không làm đổi màu của nhân sự.
 */
export function assignPersonColors(people: readonly ColorPerson[], extraIds: Iterable<string> = []): Map<string, PersonColor> {
  const seen = new Set<string>();
  const unique = people.filter((p) => !seen.has(p.id) && seen.add(p.id));
  const humans = unique.filter((p) => !p.isBot).sort(byCreated);
  const rest = [
    ...unique.filter((p) => p.isBot).sort(byCreated).map((p) => p.id),
    ...[...new Set(extraIds)].filter((id) => !seen.has(id)).sort(),
  ];
  const out = new Map<string, PersonColor>();
  const palette = personPalette(humans.length);
  humans.forEach((p, i) => out.set(p.id, palette[i]));
  hslSeries(rest.length, 30, 0).forEach((color, i) => out.set(rest[i], color));
  return out;
}

/** Màu của 1 người (chưa có trong bảng → xám như mục chưa giao). */
export const personColor = (colors: PersonColors, personId: string): PersonColor => colors.get(personId) ?? GOOGLE_COLOR;

/** Màu của 1 mục: Google → xám; còn lại theo PIC (chưa giao → xám nhạt). */
export function entryColor(entry: Pick<CalendarW14Entry, "source" | "pic">, colors: PersonColors): PersonColor {
  if (entry.source === "google") return GOOGLE_COLOR;
  return entry.pic ? personColor(colors, entry.pic.id) : GOOGLE_COLOR;
}

// ---------- Bot (OGS-229) ----------

/** Bỏ mục của bot (PIC là bot) — trừ khi ô PIC đang chọn đúng bot đó. Dùng cho tab Tháng, Tuần (Board / Việc vẫn hiện việc của bot). */
export function hideBotEntries<E extends Pick<CalendarW14Entry, "pic">>(entries: readonly E[], botIds: ReadonlySet<string>, pic: string | null): E[] {
  if (botIds.size === 0) return [...entries];
  return entries.filter((entry) => !entry.pic || !botIds.has(entry.pic.id) || entry.pic.id === pic);
}

/** Bỏ bot khỏi chú thích màu — trừ bot đang được chọn ở ô PIC. */
export function hideBotPeople<P extends { id: string }>(people: readonly P[], botIds: ReadonlySet<string>, pic: string | null): P[] {
  return people.filter((person) => !botIds.has(person.id) || person.id === pic);
}

// ---------- Định dạng ngày (OGS-229: 1 kiểu ngắn theo ngôn ngữ) ----------

const EN_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

/** Ngày: vi "1/12/2026" · en "1 Dec 2026". */
export function formatCalendarDay(ymd: Ymd, locale: AppLocale): string {
  const [y, m, d] = ymd.split("-").map(Number);
  return locale === "en" ? `${d} ${EN_MONTHS[m - 1]} ${y}` : `${d}/${m}/${y}`;
}

/** Tháng "YYYY-MM": vi "Tháng 12/2026" · en "Dec 2026". */
export function formatCalendarMonth(month: string, locale: AppLocale): string {
  const y = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7));
  return locale === "en" ? `${EN_MONTHS[m - 1]} ${y}` : `Tháng ${m}/${y}`;
}

/** Tuần: "1/12/2026 – 7/12/2026" · "1 Dec 2026 – 7 Dec 2026". */
export function formatCalendarWeek(weekStart: Ymd, locale: AppLocale): string {
  return `${formatCalendarDay(weekStart, locale)} – ${formatCalendarDay(addDays(weekStart, 6), locale)}`;
}

// ---------- Dựng mục lịch ----------

const pad = (n: number) => String(n).padStart(2, "0");
const hhmm = (minutes: number) => `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;

/** Việc / Việc con có hạn → mục lịch (ngày = hạn, giờ = giờ hạn). Không có hạn → null. */
export function taskEntry(entry: MyWorkEntry): CalendarW14Entry | null {
  if (!entry.deadline) return null;
  const kind: CalendarW14Kind = entry.kind === "item" ? "task" : "subtask";
  return {
    key: `${kind}:${entry.id}`,
    kind,
    source: "os",
    id: entry.id,
    day: entry.deadline,
    time: entry.deadlineTime ?? null,
    endTime: null,
    title: entry.title,
    pic: entry.assignee ? { id: entry.assignee.id, name: entry.assignee.name } : null,
    personIds: entry.assignee ? [entry.assignee.id] : [],
    status: entry.status,
    link: null,
  };
}

/**
 * OGS-350 — bấm chỗ trống trong ô ngày (chế độ Tháng của Lịch W14) → form Tạo việc điền sẵn Ngày làm = ngày đó VÀ Hạn = ngày đó. Lịch W14
 * chỉ tải việc theo Hạn (loadCalendarW14 → loadMyWorkByDeadline) và xếp việc vào ô theo Hạn (taskEntry) — chỉ điền Ngày làm thì lưu xong
 * việc không hiện trong ô. Người dùng vẫn xoá / đổi Hạn được trong form (xoá Hạn → việc không lên Lịch W14, vẫn ở Công việc).
 */
export function w14QuickCreateDates(day: Ymd): { defaultDate: Ymd; workDate: Ymd } {
  return { defaultDate: day, workDate: day };
}

/** Sự kiện OS / Live → mục lịch (ngày + giờ bắt đầu / kết thúc theo giờ VN). */
export function osEventEntry(event: CalendarOsEvent): CalendarW14Entry {
  const start = new Date(event.startAt);
  const end = new Date(event.endAt);
  const kind: CalendarW14Kind = event.isLive ? "live" : "event";
  const day = vnYmd(start);
  const endMin = vnYmd(end) === day ? vnMinuteOfDay(end) : 24 * 60;
  return {
    key: `${kind}:${event.id}`,
    kind,
    source: "os",
    id: event.id,
    day,
    time: hhmm(vnMinuteOfDay(start)),
    endTime: endMin >= 24 * 60 ? "24:00" : hhmm(endMin),
    title: event.title,
    pic: { id: event.owner.id, name: event.owner.name },
    personIds: [event.owner.id, ...event.attendees.map((a) => a.id)],
    status: null,
    link: null,
    ...(event.meeting ? { meetingStatus: event.meeting.status } : {}),
  };
}

/** Sự kiện Google của người xem → mục lịch (PIC = người xem). */
export function googleEntry(event: GoogleCalendarEvent, me: CalendarW14Person): CalendarW14Entry {
  return {
    key: `google:${event.id}`,
    kind: "event",
    source: "google",
    id: event.id,
    day: event.day,
    time: event.time,
    endTime: event.endTime,
    title: event.title,
    pic: { id: me.id, name: me.name },
    personIds: [me.id],
    status: null,
    link: event.link,
  };
}

/** Thứ tự trong ngày: có giờ trước (theo giờ), mục không giờ sau; rồi theo tiêu đề. */
export function compareEntries(a: CalendarW14Entry, b: CalendarW14Entry): number {
  if (a.day !== b.day) return a.day < b.day ? -1 : 1;
  const at = a.time ?? "99:99";
  const bt = b.time ?? "99:99";
  if (at !== bt) return at < bt ? -1 : 1;
  return a.title.localeCompare(b.title, "vi") || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
}

/** Gộp mọi nguồn thành danh sách mục lịch đã sắp (Google chỉ khi đã kết nối và đọc được). */
export function buildEntries(
  data: Pick<CalendarW14Data, "tasks" | "events" | "me">,
  google: readonly GoogleCalendarEvent[],
): CalendarW14Entry[] {
  return [
    ...data.tasks.flatMap((task) => taskEntry(task) ?? []),
    ...data.events.map(osEventEntry),
    ...google.map((event) => googleEntry(event, data.me)),
  ].sort(compareEntries);
}

// ---------- Lọc ----------

export interface CalendarW14Filter {
  range: DayRange;
  /** null = Tất cả nhân sự. */
  pic: string | null;
}

export const matchesPic = (entry: Pick<CalendarW14Entry, "personIds">, pic: string | null): boolean =>
  pic === null || entry.personIds.includes(pic);

/** Mục khớp bộ lọc (khoảng Từ / Đến + PIC). */
export function filterEntries<E extends Pick<CalendarW14Entry, "day" | "personIds">>(entries: readonly E[], filter: CalendarW14Filter): E[] {
  return entries.filter((entry) => inRange(entry.day, filter.range) && matchesPic(entry, filter.pic));
}

/** Việc (bản ghi màn Công việc) khớp bộ lọc — tab Việc / Board. */
export function filterTasks(tasks: readonly MyWorkEntry[], filter: CalendarW14Filter): MyWorkEntry[] {
  return tasks.filter(
    (task) => task.deadline !== null && inRange(task.deadline, filter.range) && (filter.pic === null || task.assignee?.id === filter.pic),
  );
}

/** Mục theo ngày. */
export function groupByDay<E extends { day: Ymd }>(entries: readonly E[]): Map<Ymd, E[]> {
  const out = new Map<Ymd, E[]>();
  for (const entry of entries) {
    const list = out.get(entry.day);
    if (list) list.push(entry);
    else out.set(entry.day, [entry]);
  }
  return out;
}

/** Hàng chú thích: nhân sự có mục trong khoảng (trước lọc PIC), sắp theo tên. PIC đang lọc luôn có mặt. */
export function legendPeople(
  entries: readonly CalendarW14Entry[],
  people: readonly CalendarW14Person[],
  range: DayRange,
  pic: string | null,
): CalendarW14Person[] {
  const ids = new Set(entries.filter((e) => e.source === "os" && inRange(e.day, range) && e.pic).map((e) => e.pic!.id));
  if (pic) ids.add(pic);
  const byId = new Map(people.map((p) => [p.id, p]));
  for (const entry of entries) if (entry.pic && !byId.has(entry.pic.id)) byId.set(entry.pic.id, entry.pic);
  return [...ids]
    .flatMap((id) => byId.get(id) ?? [])
    .sort((a, b) => a.name.localeCompare(b.name, "vi") || (a.id < b.id ? -1 : 1));
}

// ---------- Tab Tháng ----------

/** Các tuần (T2 → CN) phủ trọn khoảng Từ / Đến — lưới tab Tháng. */
export function gridWeeks(range: DayRange): Ymd[][] {
  const weeks: Ymd[][] = [];
  const last = range.to;
  for (let start = calendarWeekStart(range.from); start <= last; start = addDays(start, 7)) {
    weeks.push(Array.from({ length: 7 }, (_, i) => addDays(start, i)));
  }
  return weeks;
}

/** Chấm màu của 1 ô ngày (điện thoại): tối đa `max` màu theo PIC khác nhau, theo thứ tự mục; Google / chưa giao = chấm xám. */
export function dayDots(entries: readonly Pick<CalendarW14Entry, "source" | "pic">[], colors: PersonColors, max = 3): PersonColor[] {
  const seen = new Set<string>();
  const out: PersonColor[] = [];
  for (const entry of entries) {
    if (out.length >= max) break;
    const key = entry.source === "google" ? "google" : (entry.pic?.id ?? "none");
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(entryColor(entry, colors));
  }
  return out;
}

// ---------- Tab Tuần ----------

/** Tuần đầu tiên hiện ở tab Tuần: tuần chứa hôm nay nếu hôm nay trong khoảng, không thì tuần chứa ngày Từ. */
export function initialWeek(range: DayRange, today: Ymd): Ymd {
  return calendarWeekStart(inRange(today, range) ? today : range.from);
}

/** Tuần có giao với khoảng Từ / Đến không (nút ‹ › khoá khi tuần kề nằm ngoài khoảng). */
export function weekOverlaps(weekStart: Ymd, range: DayRange): boolean {
  return weekStart <= range.to && addDays(weekStart, 6) >= range.from;
}

// ---------- Tab Board ----------

/** 5 cột Board đúng thứ tự (spec mục 5) — ánh xạ sang WorkItem.status theo nhãn màn Công việc. */
export const BOARD_COLUMNS = ["TODO", "IN_PROGRESS", "IN_REVIEW", "DONE", "BLOCKED"] as const satisfies readonly WorkItemStatus[];
export type BoardColumn = (typeof BOARD_COLUMNS)[number];

export const isBoardColumn = (status: string): status is BoardColumn => (BOARD_COLUMNS as readonly string[]).includes(status);

/** Khoá việc dùng chung với editableKeys / drawer ("item:<id>" / "subtask:<id>"). */
export const taskKeyOf = (task: Pick<MyWorkEntry, "kind" | "id">): string => `${task.kind}:${task.id}`;

/** Việc theo cột Board (Đã hủy bị bỏ). `override` = trạng thái đổi tại chỗ đang chờ máy chủ. */
export function boardColumns(tasks: readonly MyWorkEntry[], override: ReadonlyMap<string, WorkItemStatus> = new Map()): Record<BoardColumn, MyWorkEntry[]> {
  const out = Object.fromEntries(BOARD_COLUMNS.map((c) => [c, [] as MyWorkEntry[]])) as Record<BoardColumn, MyWorkEntry[]>;
  for (const task of tasks) {
    const status = override.get(taskKeyOf(task)) ?? task.status;
    if (isBoardColumn(status)) out[status].push(status === task.status ? task : { ...task, status });
  }
  return out;
}

// ---------- Google ----------

/** "cập nhật x phút trước" — số phút (không âm) từ lần máy chủ lấy gần nhất. */
export function minutesSince(fetchedAt: string, now: number): number {
  const at = Date.parse(fetchedAt);
  if (Number.isNaN(at)) return 0;
  return Math.max(0, Math.floor((now - at) / 60_000));
}
