import { addDays, vnMinuteOfDay, vnToday, type Ymd } from "@/lib/calendar-time";
import type { DailyAttachment, DailyAutoSummary } from "@/lib/work-week/types";

// Daily Report (Calendar → Tuần làm việc) — phần THUẦN: hạn sửa, tóm tắt, phần tự tổng hợp + che mục người xem không được
// thấy. Có test (report-rules.test.ts). Không import server.

/** Ô báo cáo tối đa (đủ chứa báo cáo cũ 3 ô gộp lại khi sửa). */
export const REPORT_TEXT_MAX = 10000;
/** Số file đính kèm tối đa / báo cáo. */
export const DAILY_ATTACHMENT_MAX = 10;
/** Thư mục R2 của file đính kèm báo cáo ngày (bảng thư mục: lib/upload-route). */
export const DAILY_FILES_FOLDER = "daily-reports";
export const REPORT_EMPTY_ERROR = "Nhập nội dung báo cáo hoặc đính kèm ít nhất 1 tệp";
/** Báo cáo hôm qua sửa được tới 12:00 hôm nay (giờ VN). */
export const REPORT_EDIT_CUTOFF_MINUTE = 12 * 60;
export const REPORT_PREVIEW_MAX = 140;
/** Khối gắn việc người xem không được thấy → tên này (như Calendar). */
export const HIDDEN_BLOCK_TITLE = "Bận";
export const REPORT_EDIT_DENIED = "Chỉ nộp / sửa được báo cáo trong ngày, hoặc báo cáo hôm qua trước 12:00 hôm nay";

/** Ngày `date` còn nộp / sửa được tại `now`: hôm nay, hoặc hôm qua khi chưa tới 12:00 (giờ VN). */
export function canEditReportDate(date: Ymd, now: Date): boolean {
  const today = vnToday(now);
  if (date === today) return true;
  return date === addDays(today, -1) && vnMinuteOfDay(now) < REPORT_EDIT_CUTOFF_MINUTE;
}

/** 1 dòng tóm tắt: gộp khoảng trắng, cắt `max` ký tự (thêm "…"). */
export function reportPreview(text: string, max: number = REPORT_PREVIEW_MAX): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length <= max ? flat : `${flat.slice(0, max - 1).trimEnd()}…`;
}

/** Tóm tắt 1 dòng cho danh sách mọi người: chữ báo cáo; chỉ có file → "Đính kèm 2 tệp". */
export function reportListPreview(text: string, attachmentCount: number): string {
  const preview = reportPreview(text);
  if (preview || attachmentCount <= 0) return preview;
  return `Đính kèm ${attachmentCount} tệp`;
}

// ---------- File đính kèm ----------

/** Tiền tố URL công khai của file đính kèm báo cáo `date` của `userId`: `<publicUrl>/daily-reports/<userId>/<date>/`. */
export function dailyAttachmentPrefix(publicUrl: string, userId: string, date: Ymd): string {
  return `${publicUrl}/${DAILY_FILES_FOLDER}/${userId}/${date}/`;
}

/**
 * Key R2 nếu `url` là file do /api/upload-daily tạo cho ĐÚNG người + ngày này (`<tiền tố><ms>-<tên an toàn>`), ngược
 * lại null. saveDailyReport từ chối URL null; xoá object chỉ dùng key trả về ở đây.
 */
export function dailyAttachmentKey(publicUrl: string, userId: string, date: Ymd, url: string): string | null {
  if (!publicUrl) return null;
  const prefix = dailyAttachmentPrefix(publicUrl, userId, date);
  if (!url.startsWith(prefix)) return null;
  const file = url.slice(prefix.length);
  if (!/^\d+-[A-Za-z0-9._-]+$/.test(file)) return null;
  return url.slice(publicUrl.length + 1);
}

/** Đọc cột Json `attachments` — không tin dữ liệu: bỏ mục sai kiểu. */
export function parseStoredAttachments(raw: unknown): DailyAttachment[] {
  return list(raw).flatMap((a) => {
    const url = strOrNull(a.url);
    if (!url) return [];
    return [{ url, name: str(a.name, "file"), size: Math.max(0, num(a.size) ?? 0), mimeType: str(a.mimeType, "application/octet-stream") }];
  });
}

/** URL có trong `before` nhưng không còn trong `after` (file bị bỏ khi sửa báo cáo). */
export function removedAttachmentUrls(before: readonly DailyAttachment[], after: readonly DailyAttachment[]): string[] {
  const kept = new Set(after.map((a) => a.url));
  return [...new Set(before.map((a) => a.url))].filter((url) => !kept.has(url));
}

/** Phút đã qua của 1 khối tại `now` (khối đang diễn ra tính tới now), làm tròn xuống. */
export function pastBlockMinutes(startAt: Date, endAt: Date, now: Date): number {
  const end = Math.min(endAt.getTime(), now.getTime());
  return Math.max(0, Math.floor((end - startAt.getTime()) / 60_000));
}

// ---------- Phần tự tổng hợp lưu trong DB ----------

/** Như DailyAutoSummary + id việc quyết định ai xem được mục đó (che lại khi người xem khác đọc). */
export interface StoredAutoSummary {
  blocks: { title: string; minutes: number; taskKey: string | null; workItemId: string | null }[];
  totalMinutes: number;
  progressed: { key: string; title: string; from: number | null; to: number; workItemId: string | null }[];
  checklistDone: { key: string; title: string; workItemId: string | null }[];
}

export const EMPTY_AUTO: StoredAutoSummary = { blocks: [], totalMinutes: 0, progressed: [], checklistDone: [] };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const str = (value: unknown, fallback = ""): string => (typeof value === "string" ? value : fallback);
const strOrNull = (value: unknown): string | null => (typeof value === "string" ? value : null);
const num = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);
const list = (value: unknown): Record<string, unknown>[] => (Array.isArray(value) ? value.filter(isRecord) : []);

/** Đọc cột Json `auto` — không tin dữ liệu: bỏ mục sai kiểu, thiếu → mặc định. */
export function parseStoredAuto(raw: unknown): StoredAutoSummary {
  if (!isRecord(raw)) return EMPTY_AUTO;
  return {
    blocks: list(raw.blocks).map((b) => ({
      title: str(b.title),
      minutes: Math.max(0, num(b.minutes) ?? 0),
      taskKey: strOrNull(b.taskKey),
      workItemId: strOrNull(b.workItemId),
    })),
    totalMinutes: Math.max(0, num(raw.totalMinutes) ?? 0),
    progressed: list(raw.progressed).flatMap((p) => {
      const to = num(p.to);
      return to === null ? [] : [{ key: str(p.key), title: str(p.title), from: num(p.from), to, workItemId: strOrNull(p.workItemId) }];
    }),
    checklistDone: list(raw.checklistDone).map((c) => ({ key: str(c.key), title: str(c.title), workItemId: strOrNull(c.workItemId) })),
  };
}

/** Mọi id việc trong bản tổng hợp (để kiểm người xem thấy được không — 1 truy vấn). */
export function autoWorkItemIds(auto: StoredAutoSummary): string[] {
  const ids = [
    ...auto.blocks.map((b) => b.workItemId),
    ...auto.progressed.map((p) => p.workItemId),
    ...auto.checklistDone.map((c) => c.workItemId),
  ];
  return [...new Set(ids.filter((id): id is string => id !== null))];
}

/**
 * Bản cho người xem: khối gắn việc không thấy được → "Bận" (giữ số phút), việc / checklist không thấy được → bỏ.
 * `visible` null = thấy hết. Bỏ id nội bộ.
 */
export function maskAutoSummary(auto: StoredAutoSummary, visible: ReadonlySet<string> | null): DailyAutoSummary {
  const canSee = (id: string | null) => id === null || visible === null || visible.has(id);
  return {
    blocks: auto.blocks.map((b) =>
      canSee(b.workItemId) ? { title: b.title, minutes: b.minutes, taskKey: b.taskKey } : { title: HIDDEN_BLOCK_TITLE, minutes: b.minutes, taskKey: null },
    ),
    totalMinutes: auto.totalMinutes,
    progressed: auto.progressed.filter((p) => canSee(p.workItemId)).map(({ key, title, from, to }) => ({ key, title, from, to })),
    checklistDone: auto.checklistDone.filter((c) => canSee(c.workItemId)).map(({ key, title }) => ({ key, title })),
  };
}

// ---------- Ráp phần tự tổng hợp ----------

export interface DayBlock {
  title: string;
  startAt: Date;
  endAt: Date;
  taskKey: string | null;
  workItemId: string | null;
}

/** Khối đã qua trong ngày (bỏ khối chưa bắt đầu), theo giờ bắt đầu + tổng phút. */
export function summarizeBlocks(blocks: readonly DayBlock[], now: Date): Pick<StoredAutoSummary, "blocks" | "totalMinutes"> {
  const past = [...blocks]
    .sort((a, b) => a.startAt.getTime() - b.startAt.getTime())
    .map((b) => ({ title: b.title, minutes: pastBlockMinutes(b.startAt, b.endAt, now), taskKey: b.taskKey, workItemId: b.workItemId }))
    .filter((b) => b.minutes > 0);
  return { blocks: past, totalMinutes: past.reduce((sum, b) => sum + b.minutes, 0) };
}

export interface ProgressChange {
  key: string;
  title: string;
  workItemId: string | null;
  /** % cuối ngày (snapshot của ngày). */
  to: number;
  /** % của snapshot gần nhất TRƯỚC ngày đó (null = chưa có). */
  previous: number | null;
  /** Việc được tạo trong ngày đó → đầu ngày coi là 0%. */
  createdThatDay: boolean;
}

/** Việc có % đổi trong ngày: đầu ngày = snapshot trước đó (việc mới tạo trong ngày = 0); không biết đầu ngày → bỏ. */
export function progressedEntries(changes: readonly ProgressChange[]): StoredAutoSummary["progressed"] {
  return changes.flatMap((change) => {
    const from = change.previous ?? (change.createdThatDay ? 0 : null);
    if (from === null || from === change.to) return [];
    return [{ key: change.key, title: change.title, from, to: change.to, workItemId: change.workItemId }];
  });
}
