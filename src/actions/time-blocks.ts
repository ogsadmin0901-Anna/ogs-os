"use server";

import type { CalendarEventColor } from "@/lib/calendar-event-colors";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { formatBlockRange, vnYmd, type Ymd } from "@/lib/calendar-time";
import { createNotification, createOrMergeNotification } from "@/lib/notify";
import { parseInput } from "@/lib/validations/goal";
import {
  blockRangeError,
  calendarIdSchema,
  calendarRangeSchema,
  calendarTaskSearchSchema,
  createTimeBlockSchema,
  timeBlockPatchSchema,
  TIME_BLOCK_TITLE_MAX,
  type TimeBlockPatchData,
} from "@/lib/validations/time-block";
import {
  assertCanWriteOwn,
  assertOwnerCanSee,
  canEditBlock,
  canWriteOwn,
  canManageUser,
  requireCalendarAccess,
  resolveCalendarPerson,
  viewablePeopleWhere,
  requireLinkableSubtask,
  requireLinkableWorkItem,
  resolveAttendees,
  resolveBlockProduct,
  type CalendarAccess,
} from "@/lib/time-block-access";
import { storedBlockProductId } from "@/lib/time-block-product";
import { resolveLiveShiftFlag } from "@/lib/live-shift/live-shift-model";
import { humanOrSelfWhere } from "@/lib/system-users";
import { BLOCK_SELECT, BUSY_TITLE, canSeeBlock, loadCalendarRange, shapeBlock, type BlockRow } from "@/lib/time-block-queries";
import { findCalendarTasks } from "@/lib/time-block-task-queries";
import type { CalendarContext, CalendarRangeData, CalendarTask } from "@/lib/time-block-types";
import type { TimeBlockItem } from "@/lib/time-block-types";
import { ActionError } from "@/lib/action-error";
import { googleAccountEmail } from "@/lib/google/account";
import { googleConfig } from "@/lib/google/config";
import { allowedSpaceTypeWhere } from "@/lib/rbac/project-gate-model";
import {
  createBlockMeet,
  removeBlockMeet,
  syncBlockMeet,
  type BlockMeetFields,
  type BlockMeetSnapshot,
} from "@/lib/google/time-block-sync";
import { schedulePush } from "@/lib/google/os-push";
import { MEETING_MSG } from "@/lib/meetings/meeting-model";

// Calendar CÁ NHÂN (menu trái → /calendar; QMSDEV-1/7/12/13) — mỗi người 1 lịch dùng chung cho mọi space:
// sự kiện của mình + sự kiện được mời tham gia + hạn chót việc giao cho mình. Sự kiện có màu và người tham gia.
// Server action = endpoint POST public → mọi hàm tự validate (zod, src/lib/validations/time-block.ts)
// + kiểm quyền (src/lib/time-block-access.ts). Truy vấn / chuẩn hoá: src/lib/time-block-queries.ts.
// Mọi phép tính ngày / giờ theo giờ VN (src/lib/calendar-time.ts).

const nameCollator = new Intl.Collator("vi", { sensitivity: "base" });

const CALENDAR_PATH = "/calendar";

// ==================== Đọc ====================

/**
 * Người xem + mọi người dùng đang hoạt động (để mời tham gia sự kiện) + space lọc việc (không gồm CRM). Tài khoản hệ thống
 * (admin) không có trong danh sách mời / chọn lịch của người khác — trừ khi chính họ là người xem.
 */
export async function getCalendarContext(): Promise<CalendarContext> {
  const access = await requireCalendarAccess();
  const [users, viewableUsers, spaces, products, googleEmail] = await Promise.all([
    db.user.findMany({ where: { locked: false, ...humanOrSelfWhere(access.actorId) }, select: { id: true, name: true, avatarUrl: true } }),
    db.user.findMany({ where: { AND: [viewablePeopleWhere(access), humanOrSelfWhere(access.actorId)] }, select: { id: true, name: true, avatarUrl: true } }),
    db.space.findMany({
      where: {
        type: { notIn: ["CRM", "DISCOVERY"] },
        ...(access.isAdmin ? {} : { members: { some: { userId: access.actorId } }, AND: [allowedSpaceTypeWhere(access.blockedSpaceTypes)] }),
      },
      select: { id: true, name: true, key: true },
    }),
    // Sản phẩm dùng chung toàn công ty (như tab "Theo sản phẩm") → gắn cho sự kiện tự do.
    db.product.findMany({ select: { id: true, name: true } }),
    googleConfig() ? googleAccountEmail(access.actorId) : Promise.resolve(null),
  ]);
  const people = users.sort((a, b) => nameCollator.compare(a.name, b.name));
  const me = people.find((user) => user.id === access.actorId) ?? { id: access.actorId, name: access.actorName };
  // Lịch của mình: sửa được khi có "Sửa việc của mình" ở ít nhất 1 space (Người xem thuần → chỉ xem).
  const viewable = viewableUsers
    .sort((a, b) => nameCollator.compare(a.name, b.name))
    .map((user) => ({ ...user, canManage: user.id === access.actorId ? canWriteOwn(access, null) : canManageUser(access, user.id) }));
  return {
    me,
    people,
    spaces: spaces.sort((a, b) => nameCollator.compare(a.name, b.name)),
    viewable,
    products: products.sort((a, b) => nameCollator.compare(a.name, b.name) || (a.id < b.id ? -1 : 1)),
    google: { configured: googleConfig() !== null, email: googleEmail },
  };
}

/**
 * Lịch của `person` (mặc định mình) trong [from, to] (Ymd giờ VN, tính cả 2 đầu, tối đa 42 ngày): sự kiện (của người
 * đó + được mời) và hạn chót việc người đó được giao / báo cáo. Xem người khác: cùng space hoặc Admin. Sự kiện gắn việc
 * người xem không được thấy / ở space người xem không vào được → "Bận".
 */
export async function getCalendarRange(input: { from: Ymd; to: Ymd; person?: string | null }): Promise<CalendarRangeData> {
  const { from, to, person } = parseInput(calendarRangeSchema, input);
  const access = await requireCalendarAccess();
  const personId = await resolveCalendarPerson(access, person);
  return loadCalendarRange(access, personId, from, to);
}

/**
 * Việc chưa xong để chọn khi tạo sự kiện / kéo vào lịch — SUBTASK trước (kèm việc cha), rồi work item (không gồm Epic).
 * Mọi space người xem truy cập được, gồm việc space CRM (Clients) trừ Deal — OGS-146. `scope` "mine" (mặc định) = giao cho tôi /
 * tôi báo cáo · "all" = cả backlog. `spaceId` = chỉ 1 space (space ngoài quyền → không có kết quả).
 */
export async function searchCalendarTasks(input: {
  query?: string;
  scope?: "mine" | "all";
  spaceId?: string | null;
  /** "mine" của ai (lịch đang xem) — bỏ trống = mình. */
  person?: string | null;
  /** Chỉ các việc này (lọc "Chưa xếp lịch") — work item kèm subtask của nó + subtask. */
  focus?: { itemIds: string[]; subtaskIds: string[] } | null;
  limit?: number;
}): Promise<CalendarTask[]> {
  const { query, scope, spaceId, person, focus, limit } = parseInput(calendarTaskSearchSchema, input);
  const access = await requireCalendarAccess();
  const personId = await resolveCalendarPerson(access, person);
  return findCalendarTasks(access, { query, scope, personId, spaceId: spaceId ?? null, focus: focus ?? null, limit });
}

// ==================== Ghi ====================

export interface TimeBlockInput {
  /** Bỏ trống khi có subtaskId / workItemId → lấy tên subtask (ưu tiên) / work item. */
  title?: string;
  notes?: string | null;
  /** ISO instant. */
  startAt: string;
  /** ISO instant. */
  endAt: string;
  /** Màu riêng (src/lib/calendar-event-colors.ts) — null = màu mặc định. */
  color?: CalendarEventColor | null;
  /** Người tham gia (id người dùng). */
  attendeeIds?: string[];
  /** Lịch của ai — mặc định người tạo. Người khác: Admin / quyền “Xếp lịch cho người khác” ở space có người đó. */
  userId?: string | null;
  workItemId?: string | null;
  /** Subtask đang làm — có thì workItemId = việc cha của subtask (server tự đặt). */
  subtaskId?: string | null;
  /** Sản phẩm của sự kiện TỰ DO — gắn việc thì bỏ qua: sản phẩm theo việc (src/lib/time-block-product.ts). */
  productId?: string | null;
  /** Google Meet: true = tạo / giữ · false = bỏ · bỏ qua = giữ nguyên. */
  googleMeet?: boolean;
  /** Ca live (OGS-64): true = đánh dấu (phải gắn việc) · false = bỏ · bỏ qua = giữ nguyên (gỡ việc → tự bỏ). */
  isLiveShift?: boolean;
}

export type TimeBlockPatch = Partial<Omit<TimeBlockInput, "userId">>;

/** Lỗi DB → câu dễ hiểu (không lộ chi tiết Prisma); lỗi lạ ghi log phía server. */
async function guardWrite<T>(write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2025") {
      throw new ActionError("Sự kiện không còn tồn tại — hãy tải lại lịch");
    }
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2003") {
      throw new ActionError("Người dùng hoặc công việc liên quan không còn tồn tại — hãy tải lại lịch");
    }
    console.error("[time-blocks] ghi sự kiện thất bại", err);
    throw new ActionError("Không lưu được sự kiện, vui lòng thử lại");
  }
}

/** Thông báo cho chủ lịch / người tham gia khi NGƯỜI KHÁC tạo / dời / xoá / mời. */
interface BlockNotice {
  userIds: string[];
  heading: string;
  /** Câu thông báo, nhận tiêu đề block đã ẩn theo quyền của người nhận. */
  message: (quotedTitle: string) => string;
  /** Ngày mở ra khi bấm thông báo. */
  startAt: Date;
  /** Có → gộp vào thông báo chưa đọc cùng đầu câu trong NOTICE_MERGE_MS (dời 1 sự kiện nhiều lần = 1 dòng). */
  mergePrefix?: (quotedTitle: string) => string;
}

const NOTICE_MERGE_MS = 30 * 60_000;

function notifyPeople(access: CalendarAccess, block: Pick<BlockRow, "title" | "workItem" | "subtask">, notices: BlockNotice[]) {
  const targets = notices.flatMap((notice) =>
    [...new Set(notice.userIds)].filter((userId) => userId !== access.actorId).map((userId) => ({ notice, userId })),
  );
  if (targets.length === 0) return;
  after(async () => {
    try {
      await Promise.all(
        targets.map(async ({ notice, userId }) => {
          // Người nhận không xem được công việc gắn kèm → không lộ tên (giống "Bận" trên lịch).
          const canSee = await canSeeBlock(block, userId);
          const quoted = `“${canSee ? block.title : BUSY_TITLE}”`;
          const input = {
            userId,
            type: "calendar_block",
            title: notice.heading,
            message: notice.message(quoted).slice(0, 500),
            link: `${CALENDAR_PATH}?date=${vnYmd(notice.startAt)}`,
          };
          if (notice.mergePrefix) await createOrMergeNotification(input, { prefix: notice.mergePrefix(quoted), withinMs: NOTICE_MERGE_MS });
          else await createNotification(input);
        }),
      );
    } catch (err) {
      console.error("[time-blocks] gửi thông báo lịch thất bại", err);
    }
  });
}

const attendeeIdsOf = (row: Pick<BlockRow, "attendees">): string[] => row.attendees.map((attendee) => attendee.user.id);

/** Công việc gắn với block sau khi ghép input — subtask quyết định việc cha. */
interface BlockLink {
  workItemId: string | null;
  subtaskId: string | null;
  /** Space của việc gắn kèm (null = sự kiện riêng). */
  spaceId: string | null;
  /** Tên subtask (ưu tiên) / work item đang gắn — tiêu đề mặc định khi bỏ trống. */
  linkedTitle: string | null;
}

const NO_LINK: BlockLink = { workItemId: null, subtaskId: null, spaceId: null, linkedTitle: null };

/** Liên kết mới: có subtask → workItemId = việc cha của subtask (bỏ qua workItemId gửi lên). */
async function resolveNewLink(
  access: CalendarAccess,
  input: { workItemId?: string | null; subtaskId?: string | null },
  ownerId: string,
): Promise<BlockLink> {
  if (input.subtaskId) {
    const subtask = await requireLinkableSubtask(access, input.subtaskId, ownerId);
    return { workItemId: subtask.workItemId, subtaskId: subtask.id, spaceId: subtask.spaceId, linkedTitle: subtask.title };
  }
  if (input.workItemId) {
    const item = await requireLinkableWorkItem(access, input.workItemId, ownerId);
    return { workItemId: item.id, subtaskId: null, spaceId: item.spaceId, linkedTitle: item.title };
  }
  return NO_LINK;
}

/**
 * Liên kết khi sửa (ghép patch với block hiện tại). subtaskId: id = gắn subtask (việc cha theo subtask) ·
 * null = gỡ subtask, giữ việc cha. Không gửi subtaskId mà đổi workItemId sang việc khác / null → gỡ luôn subtask.
 */
async function resolvePatchedLink(access: CalendarAccess, block: BlockRow, data: TimeBlockPatchData): Promise<BlockLink> {
  const ownerId = block.userId;
  const workItemChanged = data.workItemId !== undefined && data.workItemId !== block.workItemId;
  const subtaskId = data.subtaskId !== undefined ? data.subtaskId : workItemChanged ? null : block.subtaskId;
  if (subtaskId && subtaskId !== block.subtaskId) return resolveNewLink(access, { subtaskId }, ownerId);
  if (subtaskId && block.subtask) {
    const parent = block.subtask.workItem;
    return { workItemId: parent.id, subtaskId, spaceId: parent.spaceId, linkedTitle: block.subtask.title };
  }
  const workItemId = data.workItemId !== undefined ? data.workItemId : block.workItemId;
  if (workItemId && workItemId !== block.workItemId) return resolveNewLink(access, { workItemId }, ownerId);
  if (!workItemId || !block.workItem) return NO_LINK;
  await assertOwnerCanSee(block.workItem, ownerId);
  return { workItemId, subtaskId: null, spaceId: block.workItem.spaceId, linkedTitle: block.workItem.title };
}

/** Lịch của ai khi tạo: mặc định mình; người khác cần Admin / “Xếp lịch cho người khác” (+ xem được người đó). */
async function resolveBlockOwner(access: CalendarAccess, userId: string | null | undefined): Promise<string> {
  const ownerId = await resolveCalendarPerson(access, userId);
  if (!canManageUser(access, ownerId)) {
    throw new ActionError("Cần quyền “Xếp lịch cho người khác” để xếp lịch cho người này");
  }
  return ownerId;
}

/**
 * Tạo sự kiện trên lịch của mình (hoặc lịch người khác — Admin / “Xếp lịch cho người khác”). Gắn subtask → workItemId tự thành việc cha; tiêu đề bỏ trống → tên subtask /
 * work item. Người tham gia nhận thông báo và thấy sự kiện trên lịch của họ.
 */
export async function createTimeBlock(input: TimeBlockInput): Promise<TimeBlockItem> {
  const data = parseInput(createTimeBlockSchema, input);
  const access = await requireCalendarAccess();
  const userId = await resolveBlockOwner(access, data.userId);
  const [link, attendeeIds] = await Promise.all([
    resolveNewLink(access, data, userId),
    resolveAttendees(data.attendeeIds ?? [], userId),
  ]);
  const productId = await resolveBlockProduct(storedBlockProductId(link.workItemId !== null, data.productId));
  // Lịch của chính mình: cần "Sửa việc của mình" ở space của việc gắn kèm (khối riêng: ở ít nhất 1 space).
  if (userId === access.actorId) assertCanWriteOwn(access, link.spaceId);
  const title = data.title || link.linkedTitle?.trim().slice(0, TIME_BLOCK_TITLE_MAX);
  if (!title) throw new ActionError("Dữ liệu không hợp lệ: Nhập tiêu đề cho sự kiện");
  const liveShift = resolveLiveShiftFlag(data.isLiveShift, false, link.workItemId !== null);
  if (liveShift.error !== null) throw new ActionError(liveShift.error);

  const created = await guardWrite(() =>
    db.timeBlock.create({
      data: {
        spaceId: link.spaceId,
        userId,
        workItemId: link.workItemId,
        subtaskId: link.subtaskId,
        productId,
        title,
        notes: data.notes ?? null,
        color: data.color ?? null,
        isLiveShift: liveShift.value,
        startAt: data.startAt,
        endAt: data.endAt,
        createdById: access.actorId,
        attendees: { create: attendeeIds.map((id) => ({ userId: id })) },
      },
      select: BLOCK_SELECT,
    }),
  );
  const row = data.googleMeet ? await attachNewMeet(access, created) : created;
  // OGS-217: ca Live → sự kiện trên Google Calendar của người làm ca (đã có Meet thì dùng sự kiện Meet). Chạy nền.
  if (row.isLiveShift) schedulePush([{ kind: "live_shift", id: row.id }]);
  const range = formatBlockRange(row.startAt, row.endAt);
  notifyPeople(access, row, [
    {
      userIds: [userId],
      heading: "Lịch làm việc mới",
      message: (what) => `${access.actorName} đã xếp ${what} vào lịch của bạn · ${range}`,
      startAt: row.startAt,
    },
    {
      userIds: attendeeIds,
      heading: "Lời mời sự kiện",
      message: (what) => `${access.actorName} đã mời bạn tham gia ${what} · ${range}`,
      startAt: row.startAt,
    },
  ]);
  revalidatePath(CALENDAR_PATH);
  return shapeBlock(row, access);
}

function meetSnapshot(block: Pick<BlockRow, "title" | "notes" | "startAt" | "endAt" | "userId" | "attendees">): BlockMeetSnapshot {
  return {
    title: block.title,
    notes: block.notes,
    startAt: block.startAt,
    endAt: block.endAt,
    inviteeIds: [block.userId, ...attendeeIdsOf(block)],
  };
}

/**
 * Chỉ mời vào sự kiện Google người THẤY được nội dung khối trên QMS: khối gắn việc ở space họ không vào được / việc ngoài
 * security level của họ → QMS hiện "Bận" (ẩn cả link Meet) thì mail mời Google cũng không được lộ tiêu đề / mô tả.
 */
async function withMeetInvitees(block: Pick<BlockRow, "spaceId" | "workItem" | "subtask">, snapshot: BlockMeetSnapshot): Promise<BlockMeetSnapshot> {
  const ids = [...new Set(snapshot.inviteeIds)];
  if (block.spaceId === null && !block.workItem && !block.subtask) return snapshot;
  const [admins, members, visible] = await Promise.all([
    db.user.findMany({ where: { id: { in: ids }, role: "ADMIN" }, select: { id: true } }),
    block.spaceId
      ? db.spaceMember.findMany({ where: { spaceId: block.spaceId, userId: { in: ids } }, select: { userId: true } })
      : Promise.resolve(null),
    Promise.all(ids.map(async (id) => ((await canSeeBlock(block, id)) ? id : null))),
  ]);
  const inSpace = new Set([...admins.map((user) => user.id), ...(members ?? ids.map((userId) => ({ userId }))).map((m) => m.userId)]);
  const allowed = new Set(visible.filter((id): id is string => id !== null && inSpace.has(id)));
  return { ...snapshot, inviteeIds: ids.filter((id) => allowed.has(id)) };
}

/** Sự kiện vừa tạo + Google Meet. Google lỗi → xoá sự kiện vừa tạo, báo lỗi (không để nửa vời). */
async function attachNewMeet(access: CalendarAccess, row: BlockRow): Promise<BlockRow> {
  try {
    const meet = await createBlockMeet(access.actorId, await withMeetInvitees(row, meetSnapshot(row)));
    return await guardWrite(() => db.timeBlock.update({ where: { id: row.id }, data: meet, select: BLOCK_SELECT }));
  } catch (err) {
    await db.timeBlock.deleteMany({ where: { id: row.id } }).catch((cleanup) => console.error("[time-blocks] dọn sự kiện lỗi Meet thất bại", cleanup));
    throw err;
  }
}

/** Việc gắn SAU khi sửa (đổi việc → đọc lại) — để lọc người mời Google theo quyền xem việc mới. */
async function nextLinks(block: BlockRow, link: BlockLink): Promise<Pick<BlockRow, "spaceId" | "workItem" | "subtask">> {
  if (link.workItemId === block.workItemId && link.subtaskId === block.subtaskId) return block;
  const [workItem, subtask] = await Promise.all([
    link.workItemId ? db.workItem.findUnique({ where: { id: link.workItemId }, select: BLOCK_SELECT.workItem.select }) : null,
    link.subtaskId ? db.subtask.findUnique({ where: { id: link.subtaskId }, select: BLOCK_SELECT.subtask.select }) : null,
  ]);
  return { spaceId: link.spaceId, workItem, subtask };
}

const NO_MEET = { meetUrl: null, googleEventId: null, googleOwnerId: null };

/**
 * Google Meet khi sửa (TRƯỚC khi ghi DB): bật / tắt Meet, hoặc đẩy giờ · tiêu đề · mô tả · người tham gia mới sang Google.
 * `created` = vừa tạo sự kiện Google mới (người gọi ghi DB có điều kiện, lỗi thì dọn sự kiện đó).
 */
async function patchMeet(
  access: CalendarAccess,
  block: BlockRow,
  next: BlockMeetSnapshot,
  googleMeet: boolean | undefined,
): Promise<{ changes: Prisma.TimeBlockUncheckedUpdateInput; created: BlockMeetFields | null }> {
  const link = block.googleEventId && block.googleOwnerId ? { googleEventId: block.googleEventId, googleOwnerId: block.googleOwnerId } : null;
  if (googleMeet === false) {
    if (link) await removeBlockMeet(link);
    return { changes: block.meetUrl || link ? NO_MEET : {}, created: null };
  }
  if (googleMeet === true && !block.meetUrl) {
    const created = await createBlockMeet(access.actorId, next);
    return { changes: created, created };
  }
  // Sự kiện đã bị xoá bên Google → bỏ liên kết (link Meet cũ không còn trên lịch ai) thay vì lỗi mãi.
  if (link && (await syncBlockMeet(link, await withMeetInvitees(block, meetSnapshot(block)), next)) === "gone") {
    return { changes: NO_MEET, created: null };
  }
  return { changes: {}, created: null };
}

/** Block + quyền sửa của người gọi. Người tham gia chỉ xem; block gắn việc người gọi không được xem ("Bận") → chỉ đọc. */
async function loadEditableBlock(id: string): Promise<{ block: BlockRow; access: CalendarAccess }> {
  const access = await requireCalendarAccess();
  const block = await db.timeBlock.findUnique({ where: { id }, select: BLOCK_SELECT });
  if (!block) throw new ActionError("Sự kiện không tồn tại hoặc đã bị xoá");
  // OGS-371: cuộc họp có luật riêng (người chủ trì, trạng thái, RSVP, Google) → chỉ sửa / hủy qua src/actions/meetings.ts.
  if (block.isMeeting) throw new ActionError(MEETING_MSG.meetingEditElsewhere);
  if (!canEditBlock(access, block)) throw new ActionError("Bạn không có quyền sửa sự kiện này");
  if (!(await canSeeBlock(block, access.actorId))) {
    throw new ActionError("Sự kiện này gắn với công việc bạn không có quyền xem nên không sửa được");
  }
  return { block, access };
}

/** title "" = lấy lại tên subtask / công việc đang gắn (sau khi ghép patch). */
function patchedTitle(title: string | undefined, linkedTitle: string | null): string | undefined {
  if (title === undefined || title) return title;
  const fallback = linkedTitle?.trim().slice(0, TIME_BLOCK_TITLE_MAX);
  if (!fallback) throw new ActionError("Dữ liệu không hợp lệ: Nhập tiêu đề hoặc chọn công việc");
  return fallback;
}

/** Thông báo sau khi sửa: người mới được mời · người tham gia cũ khi dời giờ · chủ lịch (nếu người tạo khác sửa). */
function updateNotices(access: CalendarAccess, prev: BlockRow, next: BlockRow): BlockNotice[] {
  const before = new Set(attendeeIdsOf(prev));
  const after = attendeeIdsOf(next);
  const added = after.filter((id) => !before.has(id));
  const kept = after.filter((id) => before.has(id));
  const oldRange = formatBlockRange(prev.startAt, prev.endAt);
  const newRange = formatBlockRange(next.startAt, next.endAt);
  const notices: BlockNotice[] = [];
  if (added.length > 0) {
    notices.push({
      userIds: added,
      heading: "Lời mời sự kiện",
      message: (what) => `${access.actorName} đã mời bạn tham gia ${what} · ${newRange}`,
      startAt: next.startAt,
    });
  }
  if (oldRange !== newRange) {
    notices.push({
      userIds: [next.userId, ...kept],
      heading: "Sự kiện thay đổi",
      message: (what) => `${access.actorName} đã dời ${what} sang ${newRange}`,
      startAt: next.startAt,
      mergePrefix: (what) => `${access.actorName} đã dời ${what}`,
    });
  }
  return notices;
}

/**
 * Sửa 1 phần sự kiện (kéo / đổi giờ / sửa nội dung / màu / người tham gia / đổi việc gắn). Được sửa: chủ lịch,
 * người tạo. Khoảng giờ kiểm sau khi ghép với giá trị hiện tại.
 */
export async function updateTimeBlock(id: string, patch: TimeBlockPatch): Promise<TimeBlockItem> {
  const blockId = parseInput(calendarIdSchema, id);
  const data = parseInput(timeBlockPatchSchema, patch ?? {});
  const { block, access } = await loadEditableBlock(blockId);

  const startAt = data.startAt ?? block.startAt;
  const endAt = data.endAt ?? block.endAt;
  const rangeError = blockRangeError(startAt, endAt);
  if (rangeError) throw new ActionError(`Dữ liệu không hợp lệ: ${rangeError}`);

  const [link, attendeeIds] = await Promise.all([
    resolvePatchedLink(access, block, data),
    data.attendeeIds === undefined ? Promise.resolve(undefined) : resolveAttendees(data.attendeeIds, block.userId),
  ]);
  // Đổi việc gắn kèm trên lịch của mình → space mới cũng phải có "Sửa việc của mình".
  if (block.userId === access.actorId && link.spaceId !== block.spaceId) assertCanWriteOwn(access, link.spaceId);
  const title = patchedTitle(data.title, link.linkedTitle);
  // Ca live: ai sửa được sự kiện thì đánh dấu được; phải còn gắn việc (gỡ việc → tự bỏ đánh dấu).
  const liveShift = resolveLiveShiftFlag(data.isLiveShift, block.isLiveShift, link.workItemId !== null);
  if (liveShift.error !== null) throw new ActionError(liveShift.error);
  const nextProductId = storedBlockProductId(link.workItemId !== null, data.productId, block.productId);
  const productId = nextProductId === block.productId ? nextProductId : await resolveBlockProduct(nextProductId);

  const meetNext: BlockMeetSnapshot = {
    title: title ?? block.title,
    notes: data.notes !== undefined ? data.notes : block.notes,
    startAt,
    endAt,
    inviteeIds: [block.userId, ...(attendeeIds ?? attendeeIdsOf(block))],
  };
  // Lọc người mời (theo việc gắn SAU khi sửa) chỉ khi còn / sắp có sự kiện Google.
  const meetActive = data.googleMeet === true || (data.googleMeet === undefined && block.googleEventId !== null);
  const meet = await patchMeet(access, block, meetActive ? await withMeetInvitees(await nextLinks(block, link), meetNext) : meetNext, data.googleMeet);

  const changes: Prisma.TimeBlockUncheckedUpdateInput = {
    ...meet.changes,
    ...(title !== undefined ? { title } : {}),
    ...(data.notes !== undefined ? { notes: data.notes } : {}),
    ...(data.color !== undefined ? { color: data.color } : {}),
    ...(data.startAt ? { startAt } : {}),
    ...(data.endAt ? { endAt } : {}),
    ...(link.workItemId !== block.workItemId ? { workItemId: link.workItemId } : {}),
    ...(link.subtaskId !== block.subtaskId ? { subtaskId: link.subtaskId } : {}),
    ...(link.spaceId !== block.spaceId ? { spaceId: link.spaceId } : {}),
    ...(productId !== block.productId ? { productId } : {}),
    ...(liveShift.value !== block.isLiveShift ? { isLiveShift: liveShift.value } : {}),
    ...(attendeeIds !== undefined
      ? { attendees: { deleteMany: {}, create: attendeeIds.map((userId) => ({ userId })) } }
      : {}),
  };
  // Vừa tạo Meet: chỉ ghi nếu chưa ai gắn Meet trong lúc đó (2 cửa sổ cùng bật) — không thì dọn sự kiện Google thừa.
  const where = meet.created ? { id: blockId, googleEventId: null } : { id: blockId };
  const row = await guardWrite(() => db.timeBlock.update({ where, data: changes, select: BLOCK_SELECT })).catch(async (err: unknown) => {
    if (meet.created) {
      await removeBlockMeet(meet.created).catch((cleanup) => console.error("[time-blocks] dọn sự kiện Google thừa thất bại", cleanup));
    }
    throw err;
  });
  // OGS-217: ca Live (cả lúc vừa bỏ đánh dấu Live) → sửa / xoá sự kiện Google đã đẩy. Chạy nền.
  if (block.isLiveShift || row.isLiveShift) schedulePush([{ kind: "live_shift", id: row.id }]);
  notifyPeople(access, row, updateNotices(access, block, row));
  revalidatePath(CALENDAR_PATH);
  return shapeBlock(row, access);
}

/** Xoá sự kiện. Cùng quyền với sửa. Chủ lịch / người tham gia nhận thông báo huỷ. */
export async function deleteTimeBlock(id: string): Promise<{ id: string }> {
  const blockId = parseInput(calendarIdSchema, id);
  const { block, access } = await loadEditableBlock(blockId);
  if (block.googleEventId && block.googleOwnerId) {
    await removeBlockMeet({ googleEventId: block.googleEventId, googleOwnerId: block.googleOwnerId });
  }
  await guardWrite(() => db.timeBlock.deleteMany({ where: { id: blockId } }));
  if (block.isLiveShift) schedulePush([{ kind: "live_shift", id: blockId }]); // OGS-217: xoá sự kiện Google đã đẩy.
  const range = formatBlockRange(block.startAt, block.endAt);
  notifyPeople(access, block, [{
    userIds: [block.userId, ...attendeeIdsOf(block)],
    heading: "Sự kiện bị huỷ",
    message: (what) => `${access.actorName} đã huỷ ${what} (${range})`,
    startAt: block.startAt,
  }]);
  revalidatePath(CALENDAR_PATH);
  return { id: blockId };
}
