import { addDays, isYmd, vnInstant, vnMinuteOfDay, vnYmd, type Ymd } from "@/lib/calendar-time";

// OGS-413 — Meeting PR2: luật THUẦN của họp lặp, nhắc trước, phạm vi sửa / hủy và việc cần làm (test: meeting-series-model.test.ts).
// Dùng chung máy chủ (src/actions/meetings.ts, src/actions/meeting-notes.ts, src/lib/meetings/meeting-reminder.ts) và form.
//  - Họp lặp: mỗi buổi 1 cuộc họp riêng (1 Meeting ID), chung 1 chuỗi (meeting_series). Không lặp / Hằng ngày / Hằng tuần (cùng thứ) /
//    Hằng tháng (cùng ngày — tháng không có ngày 29 / 30 / 31 thì bỏ qua tháng đó). Bắt buộc "Kết thúc vào ngày": sau ngày buổi đầu, cách
//    tối đa 1 năm, tổng tối đa 100 buổi.
//  - "Cả chuỗi" = các buổi CHƯA BẮT ĐẦU (+ chính buổi đang mở); buổi đã qua giữ nguyên, kể cả biên bản.
//  - Nhắc trước: Không nhắc / 5 / 15 / 30 / 60 phút (form mới mặc định 15) — Chuông cho Chủ trì + người tham dự chưa Từ chối, 1 lần / người.

export const MEETING_REPEATS = ["NONE", "DAILY", "WEEKLY", "MONTHLY"] as const;
export type MeetingRepeatValue = (typeof MEETING_REPEATS)[number];
export type MeetingFrequencyValue = Exclude<MeetingRepeatValue, "NONE">;

export const MEETING_SERIES_MAX = 100;

/** Mốc nhắc trước (phút). 0 = Không nhắc (lưu NULL). */
export const MEETING_REMINDER_CHOICES = [0, 5, 15, 30, 60] as const;
export type MeetingReminderChoice = (typeof MEETING_REMINDER_CHOICES)[number];
export const MEETING_REMINDER_DEFAULT: MeetingReminderChoice = 15;

export const MEETING_SCOPES = ["one", "series"] as const;
export type MeetingScope = (typeof MEETING_SCOPES)[number];

export const MEETING_DOC_TITLE_MAX = 200;
export const MEETING_DOC_URL_MAX = 2000;
export const MEETING_DOCS_MAX = 20;
export const MEETING_MINUTES_MAX = 20_000;
export const MEETING_ACTION_CONTENT_MAX = 500;
export const MEETING_ACTION_ITEMS_MAX = 50;

// i18n-ignore — câu lỗi gốc (dịch qua src/i18n/server-error-sources.ts)
export const MEETING_SERIES_MSG = {
  endRequired: "Chọn ngày kết thúc cho cuộc họp lặp lại",
  endBeforeStart: "Ngày kết thúc phải sau ngày của buổi đầu",
  tooFar: "Ngày kết thúc cách buổi đầu tối đa 1 năm",
  tooMany: "Cuộc họp lặp lại tối đa 100 buổi — chọn ngày kết thúc sớm hơn",
  reminderInvalid: "Mốc nhắc trước không hợp lệ",
  scopeInvalid: "Phạm vi không hợp lệ",
  notSeries: "Cuộc họp này không thuộc chuỗi lặp lại",
  seriesOrganizer: 'Đổi người chủ trì chỉ làm được cho từng buổi — chọn "Chỉ buổi này"',
  onlyOrganizerNotes: "Chỉ người chủ trì được thêm tài liệu, ghi biên bản và tạo việc",
  notesCancelled: "Cuộc họp đã hủy — không sửa tài liệu, biên bản được",
  docTitle: "Nhập tên tài liệu",
  docTitleMax: "Tên tài liệu tối đa 200 ký tự",
  docUrl: "Link tài liệu phải bắt đầu bằng http:// hoặc https://",
  tooManyDocs: "Tối đa 20 tài liệu mỗi cuộc họp",
  docNotFound: "Tài liệu không còn — tải lại để xem bản mới nhất",
  minutesMax: "Biên bản tối đa 20.000 ký tự",
  actionContent: "Nhập nội dung việc cần làm",
  actionContentMax: "Nội dung việc cần làm tối đa 500 ký tự",
  actionAssignee: "Chọn người nhận việc",
  actionDue: "Hạn không hợp lệ",
  tooManyActions: "Tối đa 50 việc cần làm mỗi cuộc họp",
  actionNotFound: "Việc cần làm không còn — tải lại để xem bản mới nhất",
  actionHasTask: "Đã tạo việc từ dòng này — không xoá được",
  assigneeNotInSpace: "Người nhận không thuộc không gian của việc — chọn người khác",
  noTaskSpace: "Cuộc họp chưa gắn không gian",
} as const;

// ---------- Lặp lại ----------

export type SeriesError = "endRequired" | "endBeforeStart" | "tooFar" | "tooMany";

const ymdParts = (day: Ymd) => day.split("-").map(Number) as [number, number, number];
const pad = (n: number) => String(n).padStart(2, "0");
const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** Ngày cuối được chọn: cùng ngày năm sau (29/02 → 28/02 năm sau). */
export function seriesLastAllowedDay(startDay: Ymd): Ymd {
  const [y, m, d] = ymdParts(startDay);
  return `${y + 1}-${pad(m)}-${pad(Math.min(d, daysInMonth(y + 1, m)))}`;
}

/**
 * Các ngày (giờ VN) của chuỗi từ `startDay` tới hết `endDay` (tính cả 2 đầu). Hằng tháng: cùng ngày trong tháng, tháng không có ngày đó thì
 * bỏ qua. Dừng khi vượt `cap` buổi (trả cap + 1 phần tử để nơi gọi biết là vượt).
 */
export function seriesDays(startDay: Ymd, frequency: MeetingFrequencyValue, endDay: Ymd, cap = MEETING_SERIES_MAX): Ymd[] {
  const out: Ymd[] = [];
  if (!isYmd(startDay) || !isYmd(endDay) || endDay < startDay) return out;
  if (frequency === "MONTHLY") {
    const [y0, m0, d] = ymdParts(startDay);
    for (let i = 0; out.length <= cap; i++) {
      const y = y0 + Math.floor((m0 - 1 + i) / 12);
      const m = ((m0 - 1 + i) % 12) + 1;
      const first = `${y}-${pad(m)}-01`;
      if (first > endDay) break;
      if (d > daysInMonth(y, m)) continue;
      const day = `${y}-${pad(m)}-${pad(d)}`;
      if (day > endDay) break;
      out.push(day);
    }
    return out;
  }
  const step = frequency === "DAILY" ? 1 : 7;
  for (let day = startDay; day <= endDay && out.length <= cap; day = addDays(day, step)) out.push(day);
  return out;
}

/** Lỗi của ô "Kết thúc vào ngày" (null = hợp lệ). */
export function seriesError(startDay: Ymd, frequency: MeetingFrequencyValue, endDay: Ymd | null | undefined): SeriesError | null {
  if (!endDay || !isYmd(endDay)) return "endRequired";
  if (endDay <= startDay) return "endBeforeStart";
  if (endDay > seriesLastAllowedDay(startDay)) return "tooFar";
  if (seriesDays(startDay, frequency, endDay).length > MEETING_SERIES_MAX) return "tooMany";
  return null;
}

export const SERIES_ERROR_MSG: Readonly<Record<SeriesError, string>> = {
  endRequired: MEETING_SERIES_MSG.endRequired,
  endBeforeStart: MEETING_SERIES_MSG.endBeforeStart,
  tooFar: MEETING_SERIES_MSG.tooFar,
  tooMany: MEETING_SERIES_MSG.tooMany,
};

/** Giờ của 1 buổi: giữ giờ bắt đầu / kết thúc (giờ VN) của buổi mẫu, đặt vào ngày `day`. */
export function timesOnDay(template: { startAt: Date; endAt: Date }, day: Ymd): { startAt: Date; endAt: Date } {
  const length = template.endAt.getTime() - template.startAt.getTime();
  const startAt = vnInstant(day, vnMinuteOfDay(template.startAt));
  return { startAt, endAt: new Date(startAt.getTime() + length) };
}

/** Các buổi (giờ bắt đầu / kết thúc) của chuỗi theo buổi đầu. Vượt giới hạn → dùng seriesError trước. */
export function seriesOccurrences(
  first: { startAt: Date; endAt: Date },
  frequency: MeetingFrequencyValue,
  endDay: Ymd,
): { startAt: Date; endAt: Date }[] {
  return seriesDays(vnYmd(first.startAt), frequency, endDay).slice(0, MEETING_SERIES_MAX).map((day) => timesOnDay(first, day));
}

/** Họp qua nửa đêm (giờ VN): ngày kết thúc khác ngày bắt đầu. */
export const crossesMidnight = (startAt: Date, endAt: Date): boolean => vnYmd(startAt) !== vnYmd(endAt);

// ---------- Sửa / hủy theo chuỗi ----------

export interface SeriesSession {
  id: string;
  startAt: Date;
  status: "SCHEDULED" | "DONE" | "CANCELLED";
}

/**
 * Buổi bị đụng khi sửa / hủy: "Chỉ buổi này" → chính buổi đó; "Cả chuỗi" → chính buổi đó + các buổi còn Đã lên lịch CHƯA BẮT ĐẦU
 * (bắt đầu sau `now`). Buổi đã qua / đã hủy / đã hoàn thành giữ nguyên. Thứ tự theo giờ bắt đầu, không trùng.
 */
export function sessionsInScope(scope: MeetingScope, current: SeriesSession, siblings: readonly SeriesSession[], now: Date): string[] {
  if (scope === "one") return [current.id];
  const upcoming = siblings
    .filter((s) => s.id !== current.id && s.status === "SCHEDULED" && s.startAt.getTime() > now.getTime())
    .sort((a, b) => a.startAt.getTime() - b.startAt.getTime() || (a.id < b.id ? -1 : 1));
  const all = [current, ...upcoming].sort((a, b) => a.startAt.getTime() - b.startAt.getTime() || (a.id < b.id ? -1 : 1));
  return all.map((s) => s.id);
}

/**
 * Sửa "Cả chuỗi" mà đổi Chủ trì → chặn (null = được). Các buổi của chuỗi được nhận ra theo Chủ trì; nếu chỉ buổi đang mở đổi người thì
 * chuỗi bị tách. Đổi Chủ trì: sửa từng buổi ("Chỉ buổi này").
 */
export function seriesEditError(scope: MeetingScope, prevOrganizerId: string, nextOrganizerId: string): string | null {
  return scope === "series" && prevOrganizerId !== nextOrganizerId ? MEETING_SERIES_MSG.seriesOrganizer : null;
}

// ---------- Nhắc trước ----------

/** Giá trị lưu DB (0 / không gửi → NULL = không nhắc). */
export const reminderToDb = (choice: number | null | undefined): number | null => (choice ? choice : null);

/** Mốc gửi nhắc (null = không nhắc). */
export function reminderAt(startAt: Date, reminderMinutes: number | null | undefined): Date | null {
  if (!reminderMinutes) return null;
  return new Date(startAt.getTime() - reminderMinutes * 60_000);
}

/** Tới mốc nhắc chưa: đã qua mốc nhắc và cuộc họp CHƯA bắt đầu (bắt đầu rồi thì thôi nhắc). */
export function reminderDue(startAt: Date, reminderMinutes: number | null | undefined, now: Date): boolean {
  const at = reminderAt(startAt, reminderMinutes);
  return !!at && at.getTime() <= now.getTime() && now.getTime() < startAt.getTime();
}

/** Người nhận nhắc: Chủ trì + người tham dự chưa Từ chối (bỏ trùng, Chủ trì đứng đầu). */
export function reminderRecipients(organizerId: string, attendees: readonly { userId: string; rsvp: string }[]): string[] {
  return [...new Set([organizerId, ...attendees.filter((a) => a.rsvp !== "DECLINED").map((a) => a.userId)])];
}

/** Đổi giờ bắt đầu / mốc nhắc → xoá dấu "đã nhắc" để nhắc lại theo giờ mới. */
export function reminderReset(prev: { startAt: Date; reminderMinutes: number | null }, next: { startAt: Date; reminderMinutes: number | null }): boolean {
  return prev.startAt.getTime() !== next.startAt.getTime() || (prev.reminderMinutes ?? null) !== (next.reminderMinutes ?? null);
}

// ---------- Việc cần làm → Task ----------

export type ActionItemState = "notCreated" | "created";

/** Trạng thái việc cần làm: có Task còn thấy được (chưa xoá mềm) → Đã tạo; không có / Task đã xoá mềm → Chưa tạo (cho tạo lại). */
export const actionItemState = (task: { id: string } | null | undefined): ActionItemState => (task ? "created" : "notCreated");

/**
 * Bấm "Tạo Task" (trong giao dịch đã khoá dòng việc cần làm): đã có Task còn thấy được → trả Task đó, không tạo mới (bấm 2 lần / 2 tab);
 * chưa có / Task đã xoá mềm → tạo.
 */
export function actionItemTaskDecision(current: { taskId: string | null; taskVisible: boolean }): { create: true } | { create: false; taskId: string } {
  if (current.taskId && current.taskVisible) return { create: false, taskId: current.taskId };
  return { create: true };
}

/** Gọi đồng bộ Google từng buổi đúng 1 lần (bỏ trùng, tuần tự) — lỗi của 1 buổi không chặn buổi khác. */
export async function syncEachOnce<T>(ids: readonly string[], push: (id: string) => Promise<T>): Promise<Map<string, T | Error>> {
  const out = new Map<string, T | Error>();
  for (const id of new Set(ids)) {
    try {
      out.set(id, await push(id));
    } catch (err) {
      out.set(id, err instanceof Error ? err : new Error(String(err)));
    }
  }
  return out;
}
