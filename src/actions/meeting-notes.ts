"use server";

import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { requireAuth, type AuthSession } from "@/lib/require-auth";
import { requireCalendarAccess, type CalendarAccess } from "@/lib/time-block-access";
import { parseInput } from "@/lib/validations/goal";
import { humanUserWhere } from "@/lib/system-users";
import { formatBlockRange } from "@/lib/calendar-time";
import { GENERAL_SPACE_KEY } from "@/lib/tasks/task-area-model";
import { SIMPLE_SPACE_TYPE } from "@/lib/space-types";
import { finishTaskCore, planTaskCore, writeTaskCore, type TaskCoreWritten } from "@/lib/tasks/create-task-core";
import { meetingActionItemSchema, meetingIdSchema, meetingMinutesSchema, meetingPrepDocSchema } from "@/lib/validations/meeting";
import { MEETING_MSG } from "@/lib/meetings/meeting-model";
import {
  actionItemTaskDecision,
  MEETING_ACTION_ITEMS_MAX,
  MEETING_DOCS_MAX,
  MEETING_SERIES_MSG,
} from "@/lib/meetings/meeting-series-model";
import { CALENDAR_PATH, loadViewableMeeting, meetingDetailOf, type MeetingRow } from "@/lib/meetings/meeting-server";
import type { MeetingActionItemInput, MeetingDetail, MeetingPerson, MeetingPrepDocInput } from "@/lib/meetings/meeting-types";

// OGS-413 — Meeting PR2: tài liệu chuẩn bị, biên bản, việc cần làm → Task (chi tiết cuộc họp). Server action = endpoint POST public → mọi
// hàm tự kiểm đăng nhập, dữ liệu vào (zod — src/lib/validations/meeting.ts) và quyền:
//  - Thêm / xoá tài liệu, ghi biên bản, thêm / xoá việc cần làm, Tạo Task: CHỈ Chủ trì, cuộc họp chưa hủy (ghi được cả khi đã Hoàn thành).
//    Người khác gọi thẳng → bị từ chối (AC7). Xem: người xem được cuộc họp (Chủ trì, người tham dự, thành viên space).
//  - Tạo Task: space của cuộc họp; cuộc họp "Khác" (không gắn space) → space General (mã GEN); không có → "Cuộc họp chưa gắn space".
//    Người nhận phải là thành viên space đó. Tạo qua hàm lõi Tạo việc (planTaskCore — quyền tạo việc của Chủ trì), hạn = hạn việc cần làm.
//  - Không tạo trùng (AC2): giao dịch khoá dòng việc cần làm (SELECT … FOR UPDATE) rồi mới xét task_id (UNIQUE) — bấm 2 lần / 2 tab chỉ ra
//    1 Task. Task đã xoá mềm → coi như chưa tạo, cho tạo lại.

type Tx = Prisma.TransactionClient;

interface NotesContext {
  session: AuthSession;
  access: CalendarAccess;
  row: MeetingRow;
}

/** Cuộc họp người gọi là Chủ trì và còn sửa ghi chú được (chưa hủy). */
async function loadNotesMeeting(id: string): Promise<NotesContext> {
  const meetingId = parseInput(meetingIdSchema, id);
  const session = await requireAuth();
  const access = await requireCalendarAccess();
  const { row, can } = await loadViewableMeeting(access, meetingId);
  if (!can.isOrganizer) throw new ActionError(MEETING_SERIES_MSG.onlyOrganizerNotes);
  if (can.readOnly) throw new ActionError(MEETING_MSG.readOnly);
  if (!can.canEditNotes) throw new ActionError(MEETING_SERIES_MSG.notesCancelled);
  return { session, access, row };
}

async function detailAfter(access: CalendarAccess, meetingId: string): Promise<MeetingDetail> {
  revalidatePath(CALENDAR_PATH);
  const { row, can } = await loadViewableMeeting(access, meetingId);
  return meetingDetailOf(row, can, access.actorId);
}

async function guardNotes<T>(write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (err) {
    if (err instanceof ActionError) throw err;
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2003") throw new ActionError(MEETING_MSG.attendeeNotFound);
    console.error("[meeting-notes] ghi thất bại", err);
    throw new ActionError("Không lưu được cuộc họp, vui lòng thử lại");
  }
}

// ---------- Tài liệu chuẩn bị ----------

/** Thêm 1 tài liệu chuẩn bị (tên + link http/https) — Chủ trì. */
export async function addMeetingPrepDoc(meetingId: string, input: MeetingPrepDocInput): Promise<MeetingDetail> {
  const doc = parseInput(meetingPrepDocSchema, input);
  const { access, row } = await loadNotesMeeting(meetingId);
  if (row.meetingPrepDocs.length >= MEETING_DOCS_MAX) throw new ActionError(MEETING_SERIES_MSG.tooManyDocs);
  await guardNotes(() => db.meetingPrepDoc.create({ data: { meetingId: row.id, title: doc.title, url: doc.url, createdById: access.actorId } }));
  return detailAfter(access, row.id);
}

/** Xoá 1 tài liệu chuẩn bị — Chủ trì. */
export async function removeMeetingPrepDoc(meetingId: string, docId: string): Promise<MeetingDetail> {
  const id = parseInput(meetingIdSchema, docId);
  const { access, row } = await loadNotesMeeting(meetingId);
  const { count } = await guardNotes(() => db.meetingPrepDoc.deleteMany({ where: { id, meetingId: row.id } }));
  if (count === 0) throw new ActionError(MEETING_SERIES_MSG.docNotFound);
  return detailAfter(access, row.id);
}

// ---------- Biên bản ----------

/** Lưu biên bản (1 ô văn bản; để trống = xoá) — Chủ trì. */
export async function saveMeetingMinutes(meetingId: string, text: string): Promise<MeetingDetail> {
  const minutes = parseInput(meetingMinutesSchema, text);
  const { access, row } = await loadNotesMeeting(meetingId);
  const { count } = await guardNotes(() =>
    db.timeBlock.updateMany({ where: { id: row.id, isMeeting: true, meetingStatus: { not: "CANCELLED" } }, data: { meetingMinutes: minutes } }),
  );
  if (count === 0) throw new ActionError(MEETING_SERIES_MSG.notesCancelled);
  return detailAfter(access, row.id);
}

// ---------- Việc cần làm ----------

/** Space nhận Task của cuộc họp: space của cuộc họp; "Khác" → space General (GEN). */
async function taskTargetOf(row: MeetingRow): Promise<{ area: "CLIENTS" | "FINANCE" | "PEOPLE" | "INTERNAL" | "GENERAL"; spaceId: string }> {
  if (!row.meetingArea) {
    const general = await db.space.findFirst({
      where: { key: { equals: GENERAL_SPACE_KEY, mode: "insensitive" }, type: SIMPLE_SPACE_TYPE },
      select: { id: true },
    });
    if (!general) throw new ActionError(MEETING_SERIES_MSG.noTaskSpace);
    return { area: "GENERAL", spaceId: general.id };
  }
  if (!row.spaceId || row.meetingArea === "GENERAL") throw new ActionError(MEETING_SERIES_MSG.noTaskSpace);
  return { area: row.meetingArea, spaceId: row.spaceId };
}

const isSpaceMember = async (spaceId: string, userId: string) => (await db.spaceMember.count({ where: { spaceId, userId } })) > 0;

/** Người nhận chọn được cho việc cần làm: thành viên space nhận Task (người dùng đang hoạt động), sắp theo tên — Chủ trì. */
export async function listMeetingActionAssignees(meetingId: string): Promise<MeetingPerson[]> {
  const { row } = await loadNotesMeeting(meetingId);
  const target = await taskTargetOf(row);
  const rows = await db.user.findMany({
    where: { locked: false, ...humanUserWhere(), spaceMembers: { some: { spaceId: target.spaceId } } },
    select: { id: true, name: true, avatarUrl: true },
  });
  const collator = new Intl.Collator("vi", { sensitivity: "base" });
  return rows.map((u) => ({ id: u.id, name: u.name, avatarUrl: u.avatarUrl })).sort((a, b) => collator.compare(a.name, b.name) || (a.id < b.id ? -1 : 1));
}

/** Thêm 1 việc cần làm (Nội dung, Người nhận bắt buộc; Hạn không bắt buộc) — Chủ trì. */
export async function addMeetingActionItem(meetingId: string, input: MeetingActionItemInput): Promise<MeetingDetail> {
  const item = parseInput(meetingActionItemSchema, input);
  const { access, row } = await loadNotesMeeting(meetingId);
  if (row.meetingActionItems.length >= MEETING_ACTION_ITEMS_MAX) throw new ActionError(MEETING_SERIES_MSG.tooManyActions);
  const assignee = await db.user.findFirst({ where: { id: item.assigneeId, locked: false, ...humanUserWhere() }, select: { id: true } });
  if (!assignee) throw new ActionError(MEETING_MSG.attendeeNotFound);
  await guardNotes(() =>
    db.meetingActionItem.create({
      data: { meetingId: row.id, content: item.content, assigneeId: assignee.id, dueDate: item.dueDate ? new Date(`${item.dueDate}T00:00:00.000Z`) : null },
    }),
  );
  return detailAfter(access, row.id);
}

/** Xoá 1 việc cần làm chưa tạo Task — Chủ trì. Đã tạo Task (còn thấy) → không xoá. */
export async function removeMeetingActionItem(meetingId: string, itemId: string): Promise<MeetingDetail> {
  const id = parseInput(meetingIdSchema, itemId);
  const { access, row } = await loadNotesMeeting(meetingId);
  const found = row.meetingActionItems.find((a) => a.id === id);
  if (!found) throw new ActionError(MEETING_SERIES_MSG.actionNotFound);
  if (found.task) throw new ActionError(MEETING_SERIES_MSG.actionHasTask);
  await guardNotes(() => db.meetingActionItem.deleteMany({ where: { id, meetingId: row.id } }));
  return detailAfter(access, row.id);
}

const escapeHtml = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Khoá dòng việc cần làm (giao dịch) → task_id hiện tại + Task đó còn thấy không (xoá mềm → không). */
async function lockActionItem(tx: Tx, meetingId: string, itemId: string): Promise<{ taskId: string | null; taskVisible: boolean }> {
  const rows = await tx.$queryRaw<{ task_id: string | null }[]>`
    SELECT "task_id" FROM "meeting_action_item" WHERE "id" = ${itemId} AND "meeting_id" = ${meetingId} FOR UPDATE`;
  if (rows.length === 0) throw new ActionError(MEETING_SERIES_MSG.actionNotFound);
  const taskId = rows[0].task_id;
  // Đọc qua client `tx` (có bộ lọc xoá mềm): Task đã xoá mềm → 0 → tạo lại.
  const taskVisible = taskId ? (await tx.workItem.count({ where: { id: taskId } })) > 0 : false;
  return { taskId, taskVisible };
}

/**
 * "Tạo Task" từ 1 việc cần làm — Chủ trì. Task: space của cuộc họp ("Khác" → General), người làm = người nhận, hạn = hạn việc cần làm.
 * Đã có Task (bấm lại / bấm 2 lần / 2 tab) → trả chi tiết, không tạo Task mới (`created` = false).
 */
export async function createTaskFromActionItem(meetingId: string, itemId: string): Promise<{ detail: MeetingDetail; created: boolean }> {
  const id = parseInput(meetingIdSchema, itemId);
  const { session, access, row } = await loadNotesMeeting(meetingId);
  const item = row.meetingActionItems.find((a) => a.id === id);
  if (!item) throw new ActionError(MEETING_SERIES_MSG.actionNotFound);
  if (item.task) return { detail: await detailAfter(access, row.id), created: false };
  const target = await taskTargetOf(row);
  if (!(await isSpaceMember(target.spaceId, item.assignee.id))) throw new ActionError(MEETING_SERIES_MSG.assigneeNotInSpace);
  const title = item.content.length > 200 ? `${item.content.slice(0, 199)}…` : item.content;
  const when = formatBlockRange(row.startAt, row.endAt);
  // i18n-ignore — mô tả việc lưu DB (tiếng Việt như việc tạo tay)
  const description = `<p>Việc cần làm từ cuộc họp “${escapeHtml(row.title)}” (${escapeHtml(when)}).</p><p>${escapeHtml(item.content)}</p>`;
  const plan = await planTaskCore(session, {
    area: target.area,
    spaceId: target.spaceId,
    title,
    description,
    assigneeId: item.assignee.id,
    ...(item.dueDate ? { deadline: item.dueDate.toISOString().slice(0, 10) } : {}),
    ...(target.area === "CLIENTS" && row.customerId ? { customerId: row.customerId, ...(row.brandId ? { brandId: row.brandId } : {}) } : {}),
  });
  const written = await guardNotes(() =>
    db.$transaction(async (tx): Promise<TaskCoreWritten | null> => {
      const decision = actionItemTaskDecision(await lockActionItem(tx, row.id, id));
      if (!decision.create) return null;
      const task = await writeTaskCore(tx, plan);
      await tx.meetingActionItem.update({ where: { id }, data: { taskId: task.id } });
      return task;
    }),
  );
  if (written) await finishTaskCore(plan, written);
  return { detail: await detailAfter(access, row.id), created: !!written };
}
