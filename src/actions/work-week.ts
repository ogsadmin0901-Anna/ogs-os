"use server";

import { closeSubtaskPipelineOnDone } from "@/lib/agent/close-on-done";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { requireAuth } from "@/lib/require-auth";
import { parseInput } from "@/lib/validations/goal";
import { assertSubtaskAccess, assertWorkItemAccess, isId } from "@/lib/authz";
import { calendarWeekStart, isYmd, vnToday, weekDays, type Ymd } from "@/lib/calendar-time";
import { vnDateFromYMD } from "@/lib/vn-time";
import { requireCalendarAccess, resolveCalendarPerson } from "@/lib/time-block-access";
import { findTaskMinutesAcrossSpaces } from "@/lib/time-block-task-minutes";
import { loadWeekTasks } from "@/lib/work-week/tasks";
import { pickWeekTasks } from "@/lib/work-week/picker";
import { planFromWeekTasks, type PlanTaskRef } from "@/lib/calendar-unscheduled";
import type { CalendarTask } from "@/lib/time-block-types";
import { upsertSnapshots } from "@/lib/work-week/snapshot";
import { findDayMinutesByUser } from "@/lib/work-week/minutes";
import { buildDailyAuto, dayRange, maskForViewer } from "@/lib/work-week/daily";
import { checklistPercent, normalizePercent, resolveProgress, snapshotKey } from "@/lib/work-week/progress";
import { manualPercentCompletes } from "@/lib/checklist-auto-done";
import { autoCompleteWorkItem } from "@/lib/work-item-auto-done";
import { parentCloseOffer } from "@/lib/parent-close";
import type { ParentCloseOffer } from "@/lib/parent-close-model";
import { logSubtaskChanges } from "@/lib/subtask-activity";
import {
  canEditReportDate,
  DAILY_ATTACHMENT_MAX,
  HIDDEN_BLOCK_TITLE,
  parseStoredAttachments,
  parseStoredAuto,
  removedAttachmentUrls,
  REPORT_EDIT_DENIED,
  REPORT_EMPTY_ERROR,
  REPORT_TEXT_MAX,
  reportListPreview,
  type StoredAutoSummary,
} from "@/lib/work-week/report-rules";
import { deleteDailyFiles, normalizeDailyAttachments } from "@/lib/work-week/daily-files";
import { humanUserWhere } from "@/lib/system-users";
import type { DailyAttachment, DailyReport, DailyReportListItem, WeekPerson, WeekTaskKind, WorkWeekView } from "@/lib/work-week/types";

// Calendar → "Tuần làm việc" (docs/calendar/WORK-WEEK.md). Server action = endpoint POST public → mọi hàm tự validate (zod)
// + kiểm quyền. Xem tuần người khác: như Calendar (cùng space / ADMIN). Sửa %: quyền sửa việc. Daily Report: mọi người đăng nhập xem được của nhau, chỉ chính chủ nộp / sửa (trong hạn).

const CALENDAR_PATH = "/calendar";
const HAS_CHECKLIST = "Việc có checklist — tiến độ tính theo checklist";
const PERSON_NOT_FOUND = "Không tìm thấy người dùng này";
const MIN_YEAR = 2000;
const MAX_YEAR = 2100;

const nameCollator = new Intl.Collator("vi", { sensitivity: "base" });

const ymdSchema = z
  .string()
  .refine(isYmd, "Ngày không hợp lệ")
  .refine((value) => {
    const year = Number(value.slice(0, 4));
    return year >= MIN_YEAR && year <= MAX_YEAR;
  }, `Chỉ hỗ trợ từ năm ${MIN_YEAR} đến ${MAX_YEAR}`);
const personSchema = z.string().min(1).max(40).optional().nullable();

const PERSON_SELECT = { id: true, name: true, avatarUrl: true } as const;

/** Lỗi phụ (chụp snapshot) không làm hỏng thao tác chính — ghi log server. */
async function quietly(label: string, task: () => Promise<unknown>): Promise<void> {
  try {
    await task();
  } catch (err) {
    console.error(`[work-week] ${label} thất bại`, err);
  }
}

// ==================== Tuần làm việc ====================

const workWeekSchema = z.object({ person: personSchema, weekStart: ymdSchema });

const weekTaskSearchSchema = z.object({
  person: personSchema,
  /** Ngày của sự kiện — lấy việc của tuần chứa ngày này. */
  day: ymdSchema,
  query: z.string().trim().max(100, "Từ khoá tối đa 100 ký tự").optional().default(""),
});
const WEEK_PICKER_LIMIT = 30;

/** Ô "Công việc liên quan" của form sự kiện: việc chưa xong của TUẦN chứa `day` (kể cả việc ngoài sprint), lọc từ khoá. */
export async function searchWeekTasks(input: { person?: string | null; day: Ymd; query?: string }): Promise<CalendarTask[]> {
  const parsed = parseInput(weekTaskSearchSchema, input);
  const access = await requireCalendarAccess();
  const personId = await resolveCalendarPerson(access, parsed.person);
  const now = new Date();
  const week = await loadWeekTasks(access, personId, calendarWeekStart(parsed.day), vnToday(now), now, "all");
  return pickWeekTasks(week.tasks, parsed.query, WEEK_PICKER_LIMIT);
}

/**
 * Kế hoạch tuần cho cảnh báo "Chưa xếp lịch" trên Lịch (src/lib/calendar-unscheduled.ts): việc CHƯA XONG có hạn chót
 * trong tuần / thuộc sprint đang chạy (loadWeekTasks chế độ "all" — kể cả việc ngoài sprint). "Đã xếp" do client tự suy ra
 * từ các khối đang có trên lưới → kéo / xoá khối là cảnh báo đổi ngay, không cần tải lại.
 */
export async function getCalendarWeekPlan(input: { person?: string | null; weekStart: Ymd }): Promise<PlanTaskRef[]> {
  const parsed = parseInput(workWeekSchema, input);
  const access = await requireCalendarAccess();
  const personId = await resolveCalendarPerson(access, parsed.person);
  const now = new Date();
  const week = await loadWeekTasks(access, personId, calendarWeekStart(parsed.weekStart), vnToday(now), now, "all");
  return planFromWeekTasks(week.tasks);
}

/** Tuần của 1 người: công việc tuần (+ chụp tiến độ hôm nay cho đường tiến độ). person bỏ trống = tôi. */
export async function getWorkWeek(input: { person?: string; weekStart: Ymd }): Promise<WorkWeekView> {
  const parsed = parseInput(workWeekSchema, input);
  const access = await requireCalendarAccess();
  const personId = await resolveCalendarPerson(access, parsed.person);
  const now = new Date();
  const today = vnToday(now);
  const weekStart = calendarWeekStart(parsed.weekStart);
  const isPerson = personId === access.actorId;

  const [person, week] = await Promise.all([
    db.user.findUnique({ where: { id: personId }, select: PERSON_SELECT }),
    loadWeekTasks(access, personId, weekStart, today, now),
  ]);
  if (!person) throw new ActionError(PERSON_NOT_FOUND);

  // Tuần đang chạy → chụp điểm hôm nay (bỏ qua dòng không đổi) để đường tiến độ luôn có số.
  if (weekStart === calendarWeekStart(today)) await quietly("chụp tiến độ", () => upsertSnapshots(week.snapshots, today));

  return {
    person,
    weekStart,
    days: weekDays(weekStart),
    today,
    tasks: week.tasks,
    summary: week.summary,
    isSelf: isPerson || access.isAdmin,
  };
}

const progressSchema = z.object({
  kind: z.enum(["item", "subtask"]),
  id: z.string().min(1).max(40),
  percent: z.number(),
});

/**
 * % hoàn thành nhập tay (0..100) cho việc / subtask KHÔNG có checklist. Ghi luôn điểm hôm nay của đường tiến độ.
 * Trả `status` sau khi lưu (% lên 100 → có thể đã tự Xong) để side panel cập nhật ô Status không cần tải lại.
 */
export async function setTaskProgress(input: {
  kind: WeekTaskKind;
  id: string;
  percent: number;
}): Promise<{ progress: number; status: string; parentReadyToClose: ParentCloseOffer | null }> {
  const parsed = parseInput(progressSchema, input);
  const percent = normalizePercent(parsed.percent);
  if (percent === null) throw new ActionError("% hoàn thành phải là số từ 0 đến 100");
  const session = await requireAuth();
  const now = new Date();
  const today = vnToday(now);

  let status: string;
  let parentReadyToClose: ParentCloseOffer | null = null;
  if (parsed.kind === "item") {
    const item = await assertWorkItemAccess(session, parsed.id, "edit");
    const checklist = await db.subtask.count({ where: { workItemId: item.id } });
    if (checklist > 0) throw new ActionError(HAS_CHECKLIST);
    await db.workItem.update({ where: { id: item.id }, data: { progress: percent } });
    // % lên 100 → tự Xong (owner 2026-11-03).
    status = manualPercentCompletes(item.status, percent) && (await autoCompleteWorkItem(item.id)) ? "DONE" : item.status;
  } else {
    const { subtask } = await assertSubtaskAccess(session, parsed.id, "edit");
    const done = manualPercentCompletes(subtask.status, percent);
    await db.$transaction(async (tx) => {
      await tx.subtask.update({ where: { id: subtask.id }, data: done ? { progress: percent, status: "DONE" } : { progress: percent } });
      // % lên 100 → subtask Xong: ghi lịch sử subtask (người nhập %).
      if (done) await logSubtaskChanges(tx, subtask.id, session.user.id, subtask, { status: "DONE" });
    });
    if (done && subtask.status !== "DONE") await closeSubtaskPipelineOnDone(subtask.id, session.user.id);
    status = done ? "DONE" : subtask.status;
    // OGS-239: không tự đóng việc cha — % lên 100 làm xong việc con cuối cùng → trả cờ để giao diện hỏi "Đóng luôn việc cha?".
    parentReadyToClose = await parentCloseOffer(session, subtask.workItemId, { childBefore: subtask.status, childAfter: status });
  }

  await quietly("chụp tiến độ", async () => {
    const ids = parsed.kind === "item" ? { itemIds: [parsed.id], subtaskIds: [] } : { itemIds: [], subtaskIds: [parsed.id] };
    const minutes = await findTaskMinutesAcrossSpaces(session.user.id, ids, now);
    const spent = (parsed.kind === "item" ? minutes.items : minutes.subtasks).get(parsed.id)?.spentMinutes ?? 0;
    const { progress } = resolveProgress({ checklist: null, manual: percent, status });
    await upsertSnapshots([{ itemKey: snapshotKey(parsed.kind, parsed.id), percent: progress, spentMinutes: spent }], today);
  });
  // Subtask → % việc cha (trung bình checklist) đổi theo: ghi luôn điểm hôm nay của việc cha.
  if (parsed.kind === "subtask") {
    await quietly("chụp tiến độ việc cha", async () => {
      const sub = await db.subtask.findUnique({ where: { id: parsed.id }, select: { workItemId: true } });
      if (!sub) return;
      const siblings = await db.subtask.findMany({ where: { workItemId: sub.workItemId }, select: { status: true, progress: true, estimate: true } });
      const parentPercent = checklistPercent(siblings);
      if (parentPercent === null) return;
      const minutes = await findTaskMinutesAcrossSpaces(session.user.id, { itemIds: [sub.workItemId], subtaskIds: [] }, now);
      const spent = minutes.items.get(sub.workItemId)?.spentMinutes ?? 0;
      await upsertSnapshots([{ itemKey: snapshotKey("item", sub.workItemId), percent: parentPercent, spentMinutes: spent }], today);
    });
  }
  revalidatePath(CALENDAR_PATH);
  return { progress: percent, status, parentReadyToClose };
}

// ==================== Daily Report ====================

type Session = Awaited<ReturnType<typeof requireAuth>>;

async function findPerson(id: string): Promise<WeekPerson> {
  const person = isId(id) ? await db.user.findUnique({ where: { id }, select: PERSON_SELECT }) : null;
  if (!person) throw new ActionError(PERSON_NOT_FOUND);
  return person;
}

/** Người xem được xem LỊCH của người này không (như Calendar: cùng space / ADMIN). */
async function canViewCalendarOf(personId: string): Promise<boolean> {
  try {
    const access = await requireCalendarAccess();
    return (await resolveCalendarPerson(access, personId)) === personId;
  } catch (err) {
    if (err instanceof ActionError) return false;
    throw err;
  }
}

/** Bản cho người xem: che việc không xem được. Báo cáo ai cũng đọc được (owner),
 *  nhưng tên sự kiện riêng (khối không gắn việc) chỉ hiện với người xem được lịch của người đó — còn lại "Bận". */
async function viewerAuto(session: Session, personId: string, auto: StoredAutoSummary) {
  const isSelf = personId === session.user.id;
  const [masked, seesCalendar] = await Promise.all([maskForViewer(session, auto), isSelf ? true : canViewCalendarOf(personId)]);
  const blocks = seesCalendar ? masked.blocks : masked.blocks.map((b) => (b.taskKey ? b : { ...b, title: HIDDEN_BLOCK_TITLE }));
  return { ...masked, blocks };
}

interface ReportRow {
  id: string;
  results: string;
  tomorrow: string;
  blockers: string;
  attachments: unknown;
  auto: unknown;
  submittedAt: Date;
  updatedAt: Date;
}

const REPORT_SELECT = {
  id: true,
  results: true,
  tomorrow: true,
  blockers: true,
  attachments: true,
  auto: true,
  submittedAt: true,
  updatedAt: true,
} as const;

async function toDailyReport(
  session: Session,
  user: WeekPerson,
  date: Ymd,
  row: ReportRow | null,
  now: Date,
): Promise<DailyReport> {
  const auto = row ? parseStoredAuto(row.auto) : await buildDailyAuto(user.id, date, now);
  return {
    id: row?.id ?? null,
    user,
    date,
    report: row?.results ?? "",
    legacy: { tomorrow: row?.tomorrow ?? "", blockers: row?.blockers ?? "" },
    attachments: parseStoredAttachments(row?.attachments),
    auto: await viewerAuto(session, user.id, auto),
    submittedAt: row?.submittedAt.toISOString() ?? null,
    updatedAt: row?.updatedAt.toISOString() ?? null,
    canEdit: user.id === session.user.id && canEditReportDate(date, now),
  };
}

const getReportSchema = z.object({ person: personSchema, date: ymdSchema });

/** Báo cáo ngày của 1 người (chưa nộp → bản nháp tự tổng hợp). person bỏ trống = tôi. */
export async function getDailyReport(input: { person?: string; date: Ymd }): Promise<DailyReport> {
  const parsed = parseInput(getReportSchema, input);
  const session = await requireAuth();
  const personId = !parsed.person || parsed.person === "me" ? session.user.id : parsed.person;
  const user = await findPerson(personId);
  const row = await db.dailyReport.findUnique({
    where: { userId_date: { userId: user.id, date: vnDateFromYMD(parsed.date) } },
    select: REPORT_SELECT,
  });
  return toDailyReport(session, user, parsed.date, row, new Date());
}

const attachmentSchema = z.object({
  url: z.string().min(1).max(1000),
  name: z.string().trim().min(1).max(200, "Tên tệp tối đa 200 ký tự"),
  size: z.number().int().min(0),
  mimeType: z.string().max(200),
});
const saveReportSchema = z.object({
  date: ymdSchema,
  report: z.string().max(REPORT_TEXT_MAX, `Báo cáo tối đa ${REPORT_TEXT_MAX} ký tự`),
  attachments: z.array(attachmentSchema).max(DAILY_ATTACHMENT_MAX, `Tối đa ${DAILY_ATTACHMENT_MAX} tệp đính kèm`),
});

/**
 * Nộp / sửa báo cáo ngày của CHÍNH MÌNH (chụp lại phần tự tổng hợp lúc lưu). 1 ô báo cáo → cột "results";
 * "tomorrow" / "blockers" (báo cáo cũ 3 ô) ghi rỗng — editor đã gộp chữ cũ vào ô báo cáo. Cần chữ HOẶC ít nhất 1 tệp.
 * File bị bỏ khỏi danh sách → xoá object R2 (best-effort).
 */
export async function saveDailyReport(input: { date: Ymd; report: string; attachments: DailyAttachment[] }): Promise<DailyReport> {
  const parsed = parseInput(saveReportSchema, input);
  const session = await requireAuth();
  const now = new Date();
  if (!canEditReportDate(parsed.date, now)) throw new ActionError(REPORT_EDIT_DENIED);
  const text = parsed.report.trim();
  const attachments = normalizeDailyAttachments(session.user.id, parsed.date, parsed.attachments);
  if (!text && attachments.length === 0) throw new ActionError(REPORT_EMPTY_ERROR);
  const access = await requireCalendarAccess();
  const today = vnToday(now);
  const user = await findPerson(session.user.id);

  // Chụp tiến độ hôm nay trước → phần "việc có tiến độ đổi" của hôm nay có số mới nhất.
  await quietly("chụp tiến độ khi nộp báo cáo", async () => {
    const week = await loadWeekTasks(access, user.id, calendarWeekStart(today), today, now, "all");
    await upsertSnapshots(week.snapshots, today);
  });
  const auto = await buildDailyAuto(user.id, parsed.date, now);
  const date = vnDateFromYMD(parsed.date);
  const previous = await db.dailyReport.findUnique({ where: { userId_date: { userId: user.id, date } }, select: { attachments: true } });
  const fields = { results: text, tomorrow: "", blockers: "", attachments: attachments.map((a) => ({ ...a })) };
  const autoJson = JSON.parse(JSON.stringify(auto));
  const row = await db.dailyReport.upsert({
    where: { userId_date: { userId: user.id, date } },
    create: { userId: user.id, date, ...fields, auto: autoJson },
    update: { ...fields, auto: autoJson },
    select: REPORT_SELECT,
  });
  if (previous) await deleteDailyFiles(user.id, parsed.date, removedAttachmentUrls(parseStoredAttachments(previous.attachments), attachments));
  revalidatePath(CALENDAR_PATH);
  return toDailyReport(session, user, parsed.date, row, now);
}

const listReportsSchema = z.object({ date: ymdSchema });

/** Báo cáo ngày của mọi người (đã nộp / chưa nộp) — mọi người xem được của nhau. */
export async function listDailyReports(input: { date: Ymd }): Promise<DailyReportListItem[]> {
  const { date } = parseInput(listReportsSchema, input);
  const session = await requireAuth();
  const now = new Date();
  const users = await db.user.findMany({
    // Tài khoản hệ thống (admin) không phải nhân viên → không có trong danh sách báo cáo ngày.
    where: { locked: false, spaceMembers: { some: {} }, ...humanUserWhere() },
    select: PERSON_SELECT,
  });
  const ids = users.map((user) => user.id);
  const reports = await db.dailyReport.findMany({
    where: { date: vnDateFromYMD(date), userId: { in: ids } },
    select: { userId: true, results: true, attachments: true, auto: true, submittedAt: true },
  });
  const byUser = new Map(reports.map((report) => [report.userId, report]));
  const live = await findDayMinutesByUser(ids.filter((id) => !byUser.has(id)), dayRange(date), now, session.user.id);
  const items = users.map((user): DailyReportListItem => {
    const report = byUser.get(user.id);
    if (!report) {
      return { user, submitted: false, submittedAt: null, preview: "", totalMinutes: live.get(user.id) ?? 0, attachmentCount: 0 };
    }
    const attachmentCount = parseStoredAttachments(report.attachments).length;
    return {
      user,
      submitted: true,
      submittedAt: report.submittedAt.toISOString(),
      preview: reportListPreview(report.results, attachmentCount),
      totalMinutes: parseStoredAuto(report.auto).totalMinutes,
      attachmentCount,
    };
  });
  // Đã nộp trước, rồi theo tên.
  return items.sort((a, b) => (a.submitted === b.submitted ? nameCollator.compare(a.user.name, b.user.name) : a.submitted ? -1 : 1));
}
