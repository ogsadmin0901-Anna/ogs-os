import { addDays, type Ymd } from "@/lib/calendar-time";
import { GOOGLE_TIME_ZONE } from "./meet-event";

// OGS-217 — đẩy Việc / Việc con có hạn và ca Live của OS sang Google Calendar của PIC (chiều OS → Google). THUẦN, test: os-push-model.test.ts.
// Phần đọc DB / gọi Google: os-push.ts. Mỗi nguồn (việc / việc con / ca Live) có tối đa 1 sự kiện trên lịch của 1 người (bảng google_event_link).
//  - Việc chỉ có ngày → sự kiện cả ngày; có giờ hạn → 30 phút, kết thúc đúng giờ hạn. Ca Live → đúng giờ ca.
//  - Việc Riêng tư / có Mức bảo mật (việc con, ca Live: theo việc cha / việc gắn) → tiêu đề "Bận (OS)", mô tả chỉ còn link.
//  - Xong / Huỷ / bỏ hạn / bỏ PIC / xoá → không còn sự kiện. Ca Live đã có sự kiện Meet → dùng sự kiện Meet, không tạo thêm.
//  - Người chưa kết nối Google: không tạo; sự kiện cũ trên lịch người đã ngắt kết nối giữ nguyên, không đụng (không có token của họ).

export type PushSourceKind = "work_item" | "subtask" | "live_shift";

export const PUSH_SOURCE_KINDS: readonly PushSourceKind[] = ["work_item", "subtask", "live_shift"];

export interface PushRef {
  kind: PushSourceKind;
  id: string;
}

export const BUSY_TITLE = "Bận (OS)";
export const OVERWRITE_NOTE = "Sự kiện do OS tạo — sửa trên OS, sửa bên Google sẽ bị ghi đè";
/** Việc có giờ hạn → sự kiện dài 30 phút, kết thúc đúng giờ hạn. */
export const TIMED_TASK_MINUTES = 30;
const TITLE_MAX = 200;

const CLOSED_STATUSES = new Set(["DONE", "CANCELLED"]);

/** Việc / việc con (đã đọc từ DB, chưa lọc). */
export interface TaskPushSource {
  kind: "work_item" | "subtask";
  id: string;
  title: string;
  status: string;
  assigneeId: string | null;
  /** Cột hạn (ngày) — Prisma @db.Date (00:00 UTC của ngày đó). */
  deadline: Date | null;
  /** Hạn có giờ (chỉ việc — OGS-61). */
  deadlineAt: Date | null;
  /** Việc thật đang làm: đã vào làm (không còn ở Discovery), không phải đề xuất chờ duyệt, thuộc 1 space. Việc con: theo việc cha. */
  active: boolean;
  /** Riêng tư / có Mức bảo mật (việc con: của việc cha). */
  hidden: boolean;
  /** Link mở việc trên OS (đủ gốc), null = máy chủ chưa có địa chỉ gốc / việc không thuộc space. */
  url: string | null;
}

export interface LivePushSource {
  kind: "live_shift";
  id: string;
  title: string;
  /** Người làm ca = chủ lịch. */
  userId: string;
  startAt: Date;
  endAt: Date;
  isLiveShift: boolean;
  /** Ca đã có sự kiện Google Meet → dùng sự kiện đó, không đẩy thêm. */
  hasMeet: boolean;
  /** Việc gắn kèm Riêng tư / có Mức bảo mật. */
  hidden: boolean;
  url: string | null;
}

export type PushSource = TaskPushSource | LivePushSource;

/** Sự kiện cần có bên Google cho 1 nguồn: trên lịch của ai + nội dung. */
export interface DesiredEvent {
  ownerId: string;
  body: Record<string, unknown>;
}

/** Hạn (ngày) của cột @db.Date → "YYYY-MM-DD". */
export function deadlineYmd(deadline: Date): Ymd {
  return deadline.toISOString().slice(0, 10);
}

function description(hidden: boolean, url: string | null): string {
  if (hidden) return url ?? "";
  return [url ? `Mở trên Ogs OS: ${url}` : null, OVERWRITE_NOTE].filter(Boolean).join("\n\n");
}

function summary(hidden: boolean, title: string): string {
  return hidden ? BUSY_TITLE : title.trim().slice(0, TITLE_MAX) || BUSY_TITLE;
}

/** Dấu để nhận ra sự kiện OS đẩy sang (không hiện trùng ở thẻ Google của trang Lịch). Không chứa nội dung việc. */
function marker(ref: PushRef): Record<string, unknown> {
  return { private: { ogsPush: "1", ogsKind: ref.kind, ogsId: ref.id } };
}

function sourceLink(url: string | null): Record<string, unknown> {
  return url ? { source: { title: "Ogs OS", url } } : {};
}

function taskTimes(source: TaskPushSource): Record<string, unknown> {
  if (source.deadlineAt) {
    const start = new Date(source.deadlineAt.getTime() - TIMED_TASK_MINUTES * 60_000);
    return {
      start: { dateTime: start.toISOString(), timeZone: GOOGLE_TIME_ZONE },
      end: { dateTime: source.deadlineAt.toISOString(), timeZone: GOOGLE_TIME_ZONE },
    };
  }
  const day = deadlineYmd(source.deadline!);
  // Hạn cả ngày là mốc, không phải cuộc họp → "Rảnh" (không chặn cả ngày khi người khác xem lịch rảnh / bận).
  return { start: { date: day }, end: { date: addDays(day, 1) }, transparency: "transparent" };
}

/** Sự kiện cần có cho nguồn này; null = không cần sự kiện nào (xoá nếu đang có). Chưa xét người đó đã kết nối Google chưa. */
export function desiredEvent(source: PushSource | null): DesiredEvent | null {
  if (!source) return null;
  if (source.kind === "live_shift") {
    if (!source.isLiveShift || source.hasMeet) return null;
    return {
      ownerId: source.userId,
      body: {
        summary: summary(source.hidden, source.title),
        description: description(source.hidden, source.url),
        start: { dateTime: source.startAt.toISOString(), timeZone: GOOGLE_TIME_ZONE },
        end: { dateTime: source.endAt.toISOString(), timeZone: GOOGLE_TIME_ZONE },
        ...sourceLink(source.url),
        extendedProperties: marker(source),
      },
    };
  }
  if (!source.active || !source.assigneeId || CLOSED_STATUSES.has(source.status)) return null;
  if (!source.deadline && !source.deadlineAt) return null;
  return {
    ownerId: source.assigneeId,
    body: {
      summary: summary(source.hidden, source.title),
      description: description(source.hidden, source.url),
      ...taskTimes(source),
      ...sourceLink(source.url),
      extendedProperties: marker(source),
    },
  };
}

/** Bản tóm tắt nội dung để so (người gọi băm SHA-256 rồi lưu) — thứ tự khoá cố định vì body dựng trong code. */
export function pushSummary(body: Record<string, unknown>): string {
  return JSON.stringify(body);
}

/** 1 liên kết đã lưu: sự kiện `eventId` trên lịch của `ownerId`, nội dung đã đẩy có tóm tắt `hash`. */
export interface PushLink {
  id: string;
  ownerId: string;
  eventId: string;
  hash: string;
}

export type PushAction =
  | { type: "create"; ownerId: string }
  | { type: "update"; link: PushLink }
  | { type: "delete"; link: PushLink };

/**
 * Việc cần làm bên Google cho 1 nguồn.
 *  - `connected`: người đã kết nối Google. Lịch người chưa / đã ngắt kết nối không bị đụng (không tạo, không sửa, không xoá).
 *  - `onlyOwner`: bước tự rà lại của 1 người — chỉ đụng lịch của chính người đó.
 *  - `hash`: tóm tắt nội dung muốn có (null khi desired = null).
 */
export function planPush(input: {
  desired: DesiredEvent | null;
  hash: string | null;
  links: readonly PushLink[];
  connected: ReadonlySet<string>;
  onlyOwner?: string;
}): PushAction[] {
  const { desired, hash, links, connected, onlyOwner } = input;
  const mine = (ownerId: string) => connected.has(ownerId) && (onlyOwner === undefined || ownerId === onlyOwner);
  const actions: PushAction[] = [];
  for (const link of links) {
    if (!mine(link.ownerId)) continue;
    if (!desired || link.ownerId !== desired.ownerId) actions.push({ type: "delete", link });
    else if (link.hash !== hash) actions.push({ type: "update", link });
  }
  if (desired && mine(desired.ownerId) && !links.some((link) => link.ownerId === desired.ownerId)) {
    actions.push({ type: "create", ownerId: desired.ownerId });
  }
  return actions;
}

/** Ghép trùng + bỏ ref sai loại. */
export function uniqueRefs(refs: readonly PushRef[]): PushRef[] {
  const seen = new Set<string>();
  const out: PushRef[] = [];
  for (const ref of refs) {
    if (!PUSH_SOURCE_KINDS.includes(ref.kind) || !ref.id) continue;
    const key = `${ref.kind}:${ref.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(ref);
  }
  return out;
}

/** Sự kiện Google này do OS đẩy sang (dấu ở extendedProperties.private). */
export function isOsPushedEvent(raw: unknown): boolean {
  if (!raw || typeof raw !== "object") return false;
  const props = (raw as { extendedProperties?: { private?: Record<string, unknown> } }).extendedProperties;
  return props?.private?.ogsPush === "1";
}
