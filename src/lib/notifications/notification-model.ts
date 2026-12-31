// Thông báo trong app V6.3 (OGS-180) — luật THUẦN (không db), dùng chung server, API, giao diện và test.
// - 5 nhóm (approve | assign | due | chat | system). Cột `type` cũ giữ làm loại chi tiết; nhóm suy từ loại (notificationGroupOf) — cùng
//   bảng với file SQL đổi dữ liệu cũ prisma/sql/2026-12-19-ogs180-notifications.sql (sửa 1 bên thì sửa cả bên kia).
// - Cài đặt: chỉ bật / tắt assign, due, chat. approve, system luôn bật.
// - Lọc quyền theo việc (dự án Riêng tư, space HR & FIN): điều kiện Prisma dựng ở đây, phần cần db ở notification-access.ts.

import type { Prisma } from "@prisma/client";
import { projectVisibleWhere } from "@/lib/projects/project-visibility";

export const NOTIFICATION_GROUPS = ["approve", "assign", "due", "chat", "system"] as const;
export type NotificationGroup = (typeof NOTIFICATION_GROUPS)[number];

/** Nhóm người dùng tắt được (cột của notification_settings). */
export const MUTABLE_GROUPS = ["assign", "due", "chat"] as const;
export type MutableGroup = (typeof MUTABLE_GROUPS)[number];

/** Nhóm luôn bật. */
export const LOCKED_GROUPS = ["approve", "system"] as const;

export const isNotificationGroup = (value: unknown): value is NotificationGroup =>
  typeof value === "string" && (NOTIFICATION_GROUPS as readonly string[]).includes(value);

export const isMutableGroup = (value: unknown): value is MutableGroup =>
  typeof value === "string" && (MUTABLE_GROUPS as readonly string[]).includes(value);

// ---------- Loại chi tiết → nhóm ----------

/** Loại chi tiết mới: giao việc / đổi người làm (OGS-180). */
export const TASK_ASSIGNED_TYPE = "task_assigned";
/** Loại chi tiết mới: việc chuyển sang Chờ duyệt, đến lượt người duyệt (cùng tên với OGS-153 / OGS-172). */
export const TASK_REVIEW_REQUEST_TYPE = "task_review_request";

/** Bình luận, nhắc tên. */
export const CHAT_TYPES: readonly string[] = [
  "workitem_comment",
  "subtask_comment",
  "bug_comment",
  "testcase_comment",
  "goal_comment",
  "calendar_comment",
  "mention",
];
/** Việc / bug / action item được giao. */
export const ASSIGN_TYPES: readonly string[] = [TASK_ASSIGNED_TYPE, "bug_assigned", "goal_action_assigned"];
/** Yêu cầu duyệt / kết quả duyệt. */
export const APPROVE_TYPES: readonly string[] = [
  TASK_REVIEW_REQUEST_TYPE,
  "task_review_approved",
  "task_review_changes",
  "agent_code_review",
  "agent_plan_proposal",
  "intake_accepted",
  "intake_declined",
];
/** Nhắc hạn (09:00 ngày đến hạn) và nhắc việc tự chọn giờ — đúng bảng của file SQL OGS-180 (đổi dữ liệu cũ, đã chạy). */
export const DUE_TYPES: readonly string[] = ["deadline_reminder", "task_reminder"];
/** OGS-311: follow-up việc đang chờ (09:00 ngày follow-up) — nhóm "due"; loại mới, không có dòng cũ nên không cần trong file SQL OGS-180. */
export const WAITING_FOLLOW_UP_TYPE = "waiting_follow_up";
/** OGS-377: nhắc Check in (từ 09:00 VN) / Check out (từ 18:00 VN) ngày làm việc — nhóm "due"; loại mới, không có dòng cũ. */
export const ATTENDANCE_CHECK_IN_REMINDER_TYPE = "attendance_check_in_reminder";
export const ATTENDANCE_CHECK_OUT_REMINDER_TYPE = "attendance_check_out_reminder";
/** OGS-413: nhắc trước cuộc họp (5 / 15 / 30 / 60 phút) — nhóm "due"; loại mới, không có dòng cũ. */
export const MEETING_REMINDER_TYPE = "meeting_reminder";
/** Mọi loại thuộc nhóm "due" (gồm loại thêm sau OGS-180). */
export const ALL_DUE_TYPES: readonly string[] = [
  ...DUE_TYPES,
  WAITING_FOLLOW_UP_TYPE,
  ATTENDANCE_CHECK_IN_REMINDER_TYPE,
  ATTENDANCE_CHECK_OUT_REMINDER_TYPE,
  MEETING_REMINDER_TYPE,
];

/** Nhóm của 1 loại chi tiết. Loại lạ → system. */
export function notificationGroupOf(type: string): NotificationGroup {
  if (CHAT_TYPES.includes(type)) return "chat";
  if (ASSIGN_TYPES.includes(type)) return "assign";
  if (APPROVE_TYPES.includes(type)) return "approve";
  if (ALL_DUE_TYPES.includes(type)) return "due";
  return "system";
}

// ---------- Tham số lọc theo nhóm ----------

/** Câu lỗi khi ?type= / bộ lọc không phải 1 trong 5 nhóm. */
export const NOTIFICATION_GROUP_INVALID = "Nhóm thông báo không hợp lệ — chọn approve, assign, due, chat hoặc system";

export type GroupParse = { ok: true; group: NotificationGroup | null } | { ok: false };

/** ?type=… của API / bộ lọc màn hình: trống / "all" → mọi nhóm; nhóm lạ → lỗi (422). */
export function parseGroupParam(value: string | null | undefined): GroupParse {
  const v = value?.trim() ?? "";
  if (v === "" || v === "all") return { ok: true, group: null };
  return isNotificationGroup(v) ? { ok: true, group: v } : { ok: false };
}

/** Chip "Chưa đọc" của trang /notifications (OGS-254): ?type=unread — CHỈ trang dùng, API vẫn kiểm bằng parseGroupParam. */
export const UNREAD_FILTER = "unread";

/** Bộ lọc của trang /notifications: "all", "unread" hoặc 1 nhóm. */
export type NotificationPageFilter = NotificationGroup | "all" | typeof UNREAD_FILTER;

/** ?type=… của trang /notifications → bộ lọc + điều kiện đọc. Giá trị lạ → coi như Tất cả (trang không báo lỗi). */
export function parsePageFilter(value: string | null | undefined): {
  filter: NotificationPageFilter;
  group: NotificationGroup | null;
  unreadOnly: boolean;
} {
  const v = value?.trim() ?? "";
  if (v === UNREAD_FILTER) return { filter: UNREAD_FILTER, group: null, unreadOnly: true };
  const parsed = parseGroupParam(v);
  const group = parsed.ok ? parsed.group : null;
  return { filter: group ?? "all", group, unreadOnly: false };
}

// ---------- Chia danh sách theo ngày (OGS-254) ----------

export type NotificationDayKind = "today" | "yesterday" | "date";

export interface NotificationDaySection<T> {
  /** "yyyy-mm-dd" ngày lịch VN — làm key. */
  key: string;
  kind: NotificationDayKind;
  /** "dd/mm/yyyy" (giờ VN) — tiêu đề nhóm khi kind = "date". */
  date: string;
  items: T[];
}

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const pad2 = (n: number) => String(n).padStart(2, "0");

/** Ngày lịch VN (Asia/Ho_Chi_Minh, UTC+7, không DST) của 1 thời điểm. */
function vnDay(instant: Date): { key: string; date: string } {
  const vn = new Date(instant.getTime() + VN_OFFSET_MS);
  const y = vn.getUTCFullYear();
  const m = pad2(vn.getUTCMonth() + 1);
  const d = pad2(vn.getUTCDate());
  return { key: `${y}-${m}-${d}`, date: `${d}/${m}/${y}` };
}

/**
 * Chia thông báo theo ngày lịch VN: Hôm nay, Hôm qua, rồi từng ngày "dd/mm/yyyy". Giữ thứ tự của danh sách (mới nhất trước); nhóm theo
 * thứ tự gặp ngày lần đầu.
 */
export function groupNotificationsByDay<T extends { createdAt: Date | string }>(rows: readonly T[], now: Date = new Date()): NotificationDaySection<T>[] {
  const today = vnDay(now).key;
  const yesterday = vnDay(new Date(now.getTime() - DAY_MS)).key;
  const sections = new Map<string, NotificationDaySection<T>>();
  for (const row of rows) {
    const day = vnDay(new Date(row.createdAt));
    let section = sections.get(day.key);
    if (!section) {
      const kind: NotificationDayKind = day.key === today ? "today" : day.key === yesterday ? "yesterday" : "date";
      section = { key: day.key, kind, date: day.date, items: [] };
      sections.set(day.key, section);
    }
    section.items.push(row);
  }
  return [...sections.values()];
}

// ---------- Cài đặt theo người ----------

export interface NotificationSettingsRow {
  assign: boolean;
  due: boolean;
  chat: boolean;
  updatedAt: Date | null;
}

/** Chưa có dòng = bật hết. */
export const DEFAULT_SETTINGS: NotificationSettingsRow = { assign: true, due: true, chat: true, updatedAt: null };

/** Người có cài đặt `row` (null = chưa có dòng) có nhận nhóm `group` không. approve / system luôn nhận. */
export function groupEnabled(row: Pick<NotificationSettingsRow, MutableGroup> | null, group: NotificationGroup): boolean {
  if (!isMutableGroup(group)) return true;
  return row ? row[group] : true;
}

export const NOTIFICATION_SETTINGS_MSG = {
  locked: "Duyệt và Hệ thống luôn bật, không tắt được",
  unknownKey: "Không có cài đặt thông báo này",
  notBoolean: "Giá trị cài đặt thông báo phải là bật hoặc tắt",
  empty: "Chưa chọn cài đặt thông báo nào để lưu",
} as const;

export type SettingsPatch = Partial<Record<MutableGroup, boolean>>;
export type SettingsPatchParse = { ok: true; patch: SettingsPatch } | { ok: false; error: string };

/**
 * Thân PATCH cài đặt: chỉ assign / due / chat (true / false). approve / system = true được nhận (không đổi gì); = false → lỗi. Khoá lạ,
 * giá trị không phải true / false, hoặc không có gì để lưu → lỗi (API trả 422).
 */
export function parseSettingsPatch(body: Record<string, unknown>): SettingsPatchParse {
  const patch: SettingsPatch = {};
  let touched = false;
  for (const [key, value] of Object.entries(body)) {
    if ((LOCKED_GROUPS as readonly string[]).includes(key)) {
      if (value !== true) return { ok: false, error: NOTIFICATION_SETTINGS_MSG.locked };
      touched = true;
      continue;
    }
    if (!isMutableGroup(key)) return { ok: false, error: NOTIFICATION_SETTINGS_MSG.unknownKey };
    if (typeof value !== "boolean") return { ok: false, error: NOTIFICATION_SETTINGS_MSG.notBoolean };
    patch[key] = value;
    touched = true;
  }
  if (!touched) return { ok: false, error: NOTIFICATION_SETTINGS_MSG.empty };
  return { ok: true, patch };
}

export interface NotificationSettingsApi {
  approve: true;
  assign: boolean;
  due: boolean;
  chat: boolean;
  system: true;
  updated_at: string | null;
}

export function toSettingsApi(row: NotificationSettingsRow | null): NotificationSettingsApi {
  const r = row ?? DEFAULT_SETTINGS;
  return { approve: true, assign: r.assign, due: r.due, chat: r.chat, system: true, updated_at: r.updatedAt?.toISOString() ?? null };
}

// ---------- Việc mà thông báo nói tới ----------

const WORK_ITEM_LINK = /^(?:\/spaces\/[^/?#]+\/work-items|\/my-work)\/([a-z0-9]{1,30})(?:[/?#]|$)/i;

/** Id việc trong link "/spaces/<space>/work-items/<id>" hoặc màn việc gọn "/my-work/<id>" (OGS-242); null khi link khác dạng. */
export function workItemIdFromLink(link: string | null | undefined): string | null {
  if (!link) return null;
  return WORK_ITEM_LINK.exec(link)?.[1] ?? null;
}

export const CONTEXT_MAX = 255;

/** Dòng ngữ cảnh "Tên space · TASK-0012" (bỏ phần trống; cả hai trống → null). */
export function notificationContext(spaceName: string | null | undefined, code: string | null | undefined): string | null {
  const text = [spaceName?.trim(), code?.trim()].filter((part): part is string => !!part).join(" · ");
  return text ? text.slice(0, CONTEXT_MAX) : null;
}

// ---------- Ai nhận thông báo giao việc / đến lượt duyệt ----------

/** Người nhận thông báo giao việc: người làm mới khác người làm cũ, không phải người thao tác (tự giao cho mình → không báo). */
export function assignRecipient(change: { actorId: string; prevAssigneeId: string | null; nextAssigneeId: string | null }): string | null {
  const next = change.nextAssigneeId;
  if (!next || next === change.prevAssigneeId || next === change.actorId) return null;
  return next;
}

// Người nhận thông báo "đến lượt duyệt": review-recipients-model.ts (OGS-301 — khớp hàng "Chờ tôi duyệt", kể cả việc báo CEO).

const TITLE_MAX = 255;
const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** Chữ của thông báo giao việc (lưu bằng tiếng Việt như các thông báo khác). */
export function assignNotice(actorName: string, itemTitle: string): { title: string; message: string } {
  return { title: clip(`Được giao: ${itemTitle}`, TITLE_MAX), message: `${actorName} giao việc này cho bạn` };
}

/** Chữ của thông báo đến lượt duyệt. */
export function reviewNotice(actorName: string, itemTitle: string): { title: string; message: string } {
  return { title: clip(`Chờ bạn duyệt: ${itemTitle}`, TITLE_MAX), message: `${actorName} gửi việc này cho bạn duyệt` };
}

// ---------- Lọc quyền lúc gửi và lúc đọc ----------

/** Người nhận / người đọc thông báo. */
export interface NotificationViewer {
  userId: string;
  /** Admin hệ thống (enum ADMIN). */
  isAdmin: boolean;
  /** Tài khoản bot (enum SYSTEM) — không bao giờ thấy việc HR & FIN. */
  isBot: boolean;
  /** Space người này là Owner / có "Quản trị space" (xem được mọi dự án Riêng tư trong đó). */
  managedSpaceIds: readonly string[];
}

const NOT_HR_FIN_ITEM: Prisma.WorkItemWhereInput[] = [{ spaceId: null }, { space: { type: { not: "HR_FIN" } } }];

/** Admin (không phải bot) thấy mọi thông báo về việc. */
export const seesAllItems = (viewer: NotificationViewer) => viewer.isAdmin && !viewer.isBot;

/**
 * Điều kiện Prisma: việc mà `viewer` được nhận / thấy thông báo ({} = mọi việc).
 * - Space HR & FIN: chỉ thành viên space (Admin: mọi việc; bot: không bao giờ).
 * - Dự án Riêng tư (việc là Epic của dự án, hoặc việc con trực tiếp của Epic đó): chỉ người xem được dự án — người tham gia, PIC,
 *   người tạo, Agent lên plan, Owner / Quản lý space, Admin (cùng luật projectVisibleWhere).
 */
export function itemVisibleWhere(viewer: NotificationViewer): Prisma.WorkItemWhereInput {
  if (seesAllItems(viewer)) return {};
  const hrFin: Prisma.WorkItemWhereInput = viewer.isBot
    ? { OR: [...NOT_HR_FIN_ITEM] }
    : { OR: [...NOT_HR_FIN_ITEM, { space: { members: { some: { userId: viewer.userId } } } }] };
  const hiddenProject: Prisma.SpaceProjectWhereInput = {
    visibility: "PRIVATE",
    NOT: projectVisibleWhere(viewer.userId, viewer.managedSpaceIds),
  };
  return {
    AND: [
      hrFin,
      { NOT: { projectGroup: { is: { project: hiddenProject } } } },
      // parentId null phải ghi rõ: NOT trên quan hệ cha sinh "parentId IN (…)" → NULL → loại nhầm việc không có cha.
      { OR: [{ parentId: null }, { NOT: { parent: { is: { projectGroup: { is: { project: hiddenProject } } } } } }] },
    ],
  };
}

/** Điều kiện Prisma trên bảng notification: thông báo không gắn việc, hoặc gắn việc `viewer` còn xem được. */
export function notificationItemWhere(viewer: NotificationViewer): Prisma.NotificationWhereInput {
  if (seesAllItems(viewer)) return {};
  return { OR: [{ workItemId: null }, { workItem: { is: itemVisibleWhere(viewer) } }] };
}

/**
 * OGS-291: gộp các điều kiện trên work_item (bỏ phần rỗng / null). Không còn điều kiện nào → null (không cần lọc theo việc).
 */
export function combineItemFilters(parts: readonly (Prisma.WorkItemWhereInput | null | undefined)[]): Prisma.WorkItemWhereInput | null {
  const kept = parts.filter((p): p is Prisma.WorkItemWhereInput => !!p && Object.keys(p).length > 0);
  if (kept.length === 0) return null;
  return kept.length === 1 ? kept[0] : { AND: kept };
}

/**
 * OGS-291: điều kiện trên notification khi đã biết trước id các việc người đọc còn xem được (trong số việc gắn với thông báo của họ):
 * thông báo không gắn việc, hoặc gắn 1 việc trong danh sách. Cùng kết quả với `workItem: { is: <điều kiện> }` nhưng không bắt
 * PostgreSQL chạy lại câu con trên work_item cho từng thông báo (trang Thông báo đứng ở khung xám).
 */
export function notificationItemsInWhere(visibleItemIds: readonly string[]): Prisma.NotificationWhereInput {
  if (visibleItemIds.length === 0) return { workItemId: null };
  return { OR: [{ workItemId: null }, { workItemId: { in: [...visibleItemIds] } }] };
}

/** Chia danh sách id thành từng lô (giới hạn số tham số của 1 câu SQL). */
export function chunkIds<T>(ids: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < ids.length; i += size) out.push(ids.slice(i, i + size));
  return out;
}

// ---------- Dữ liệu trả ra API ----------

export interface NotificationRowLike {
  id: string;
  type: string;
  category: string;
  title: string;
  message: string;
  context: string | null;
  link: string | null;
  read: boolean;
  readAt: Date | null;
  createdAt: Date;
}

export interface NotificationApi {
  id: string;
  /** Nhóm: approve | assign | due | chat | system. */
  type: NotificationGroup;
  /** Loại chi tiết (task_assigned, mention…). */
  kind: string;
  title: string;
  message: string;
  context: string | null;
  link: string | null;
  read: boolean;
  read_at: string | null;
  created_at: string;
}

export function toNotificationApi(row: NotificationRowLike): NotificationApi {
  return {
    id: row.id,
    type: isNotificationGroup(row.category) ? row.category : "system",
    kind: row.type,
    title: row.title,
    message: row.message,
    context: row.context,
    link: row.link,
    read: row.read,
    read_at: row.readAt?.toISOString() ?? null,
    created_at: row.createdAt.toISOString(),
  };
}

/** Số dòng tối đa mỗi lần đọc danh sách (API ?limit=, chuông, trang /notifications). */
export const LIST_LIMIT_DEFAULT = 50;
export const LIST_LIMIT_MAX = 100;

/** ?limit= của API: trống → mặc định; số nguyên 1..100; sai → null (422). */
export function parseLimitParam(value: string | null | undefined): number | null {
  const v = value?.trim() ?? "";
  if (v === "") return LIST_LIMIT_DEFAULT;
  if (!/^\d{1,3}$/.test(v)) return null;
  const n = Number(v);
  return n >= 1 && n <= LIST_LIMIT_MAX ? n : null;
}

// ---------- Khung API /api/v1/notifications, /api/v1/notification-settings ----------

export const NOTIFICATION_API_MSG = {
  notFound: "Không tìm thấy thông báo",
  limitInvalid: "Số dòng (limit) phải từ 1 đến 100",
  bodyInvalid: "Dữ liệu gửi lên không hợp lệ",
  serverError: "Lỗi máy chủ, vui lòng thử lại",
  crossSite: "Yêu cầu không cùng nguồn — bị từ chối",
  rateLimited: "Thao tác quá nhanh — thử lại sau ít giây",
  unauthorized: "Bạn cần đăng nhập lại",
} as const;

/** POST / PATCH: header Origin (nếu có) phải cùng host — chặn trang khác gọi bằng cookie của người dùng (cùng luật /api/v1/tasks). */
export function isSameOrigin(origin: string | null, host: string | null): boolean {
  if (!origin) return true;
  if (!host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}
