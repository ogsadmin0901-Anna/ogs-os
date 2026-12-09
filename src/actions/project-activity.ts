"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { ActionError } from "@/lib/action-error";
import { readableWorkItemWhere, type AuthzSession } from "@/lib/authz";
import { parseInput } from "@/lib/validations/goal";
import { GOAL_NOTE_BODY_MAX, GOAL_NOTE_TITLE_MAX } from "@/lib/goal-status";
import { discoveryPriority } from "@/lib/discovery-score";
import { isFeedbackBoardSpaceKey } from "@/lib/feedback-space";
import {
  CHECK_IN_NOTE_MAX,
  CHECK_IN_NUMBER_MAX,
  isCheckInStatus,
  isValidCheckInValue,
  planCheckInTargets,
  toCheckInStatus,
  toProjectStatus,
  type CurrentTarget,
} from "@/lib/projects/check-in";
import { addDays, isYmd, vnToday, vnYmd, type Ymd } from "@/lib/calendar-time";
import { parseDateOnly } from "@/lib/date-only";
import { EPIC_TYPE_NAME } from "@/lib/epic-type";
import { IN_DELIVERY } from "@/lib/intake";
import { taskTypeLabel } from "@/lib/projects/model";
import {
  buildWeeklyTargetRows,
  planWeeklyWrite,
  resolvePlanItemIds,
  sprintForWeek,
  type SprintLike,
  supplementedOn,
  updatesLiveNumbers,
  WEEK_CHANGED_ERROR,
  weekOptions,
  weekSprintLabels,
  weekSprintTasks,
  weekWriteError,
  WEEKLY_DIRECTION_MAX,
  WEEKLY_LEARNING_MAX,
  WEEKLY_PLAN_ITEMS_MAX,
  WEEKLY_TASK_TYPES,
  weeklyLearningTitle,
  weekOf,
  isWeekStart,
  INVALID_WEEK_ERROR,
  type StoredWeeklyCheckIn,
  type WeeklyTargetSource,
} from "@/lib/projects/weekly-check-in-model";
import { moveToSprint } from "@/actions/sprints";
import { compareDiscoveryRows } from "@/lib/projects/discovery-tab";
import { loadProjectAccess } from "@/lib/projects/project-access";
import { importSafely, syncProjectMemory } from "@/lib/corp-memory/import";
import type {
  CreateProjectCheckInInput,
  ProjectActivityData,
  ProjectCheckInItem,
  ProjectDiscoveryItem,
  ProjectNoteItem,
  ProjectWeeklyCheckInItem,
  ProjectWeeklyData,
  ProjectWeeklyTask,
  SaveProjectWeeklyCheckInInput,
  SaveProjectWeeklyCheckInResult,
} from "@/lib/projects/types";
import { isClosedStatus } from "@/lib/work-item-status";

// Trang 1 dự án — tab Check-in / Learnings / Discovery (EXC-1401). Quyền (docs/AUTHZ.md, như sửa dự án ở actions/projects.ts):
//  - xem 3 tab: xem được space của dự án;
//  - check-in (kể cả đổi số thực tế chỉ tiêu) + thêm Learning: sửa được dự án — "issue.edit", hoặc "issue.edit_own" + là PIC / người tạo;
//  - sửa / xoá Learning: tác giả, hoặc "issue.edit" (admin space);
//  - check-in không sửa / xoá được (lần này);
//  - tab Discovery: chỉ mục người xem đọc được (readableWorkItemWhere — security level + thành viên space).
// Ghi check-in = 1 transaction: khoá hàng dự án (2 người check-in cùng lúc xếp hàng nhau) → tạo check-in → đọc số thực tế hiện tại
// của các chỉ tiêu có nhập (valueBefore) → ghi dòng trước → sau → ghi số mới vào chỉ tiêu → trạng thái dự án = check-in vừa tạo.
// EXC-1758: tab Check-in thành check-in THEO TUẦN nối plan tuần sau (saveProjectWeeklyCheckIn): 1 dòng / dự án / tuần (T2–CN giờ VN),
// cùng quyền check-in ở trên (loadProjectAccess.canEdit); số mới vẫn ghi vào số thực tế chỉ tiêu nên BXH dự án (EXC-1726) không đổi
// cách tính. US chọn cho tuần sau đưa vào sprint tuần sau bằng moveToSprint (cùng đường kéo việc vào sprint của Backlog / Tuần làm
// việc); chưa có sprint tuần sau thì chỉ lưu vào plan, US ở lại Backlog. Check-in cũ (createProjectCheckIn) giữ nguyên để xem lịch sử.
// EXC-1948: gửi được cả 4 tuần đã qua gần nhất (bổ sung / sửa, cùng quyền); tuần đã qua chỉ đổi số / trạng thái chỉ tiêu + trạng thái
// dự án khi chưa có check-in tuần mới hơn (G2), không tự chuyển US vào sprint (G3). getProjectWeeklyCheckIn đọc 1 tuần cho ô "Tuần".

const NO_CHECK_IN = "Bạn không có quyền check-in dự án này";
const NO_NOTE_WRITE = "Bạn không có quyền thêm Learning cho dự án này";
const NO_NOTE_MODIFY = "Chỉ người viết hoặc admin space mới sửa / xoá được Learning này";
const NOTE_NOT_FOUND = "Learning này không còn tồn tại";
const DISCOVERY_MAX = 200;
/** Lịch sử check-in / Learnings hiện tối đa (như update của Goal). */
const HISTORY_MAX = 200;

const PERSON = { select: { id: true, name: true, avatarUrl: true } } as const;
const idSchema = z.string().trim().min(1).max(40);

function changed(spaceId: string): void {
  revalidatePath(`/spaces/${spaceId}/projects`, "layout");
  // Khối Mục tiêu trên tab Timeline (?project=) đọc số thực tế chỉ tiêu.
  revalidatePath(`/spaces/${spaceId}/timeline`);
}

// ---------- Đọc ----------

async function loadCheckIns(projectId: string): Promise<ProjectCheckInItem[]> {
  const rows = await db.spaceProjectCheckIn.findMany({
    where: { projectId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: {
      id: true,
      status: true,
      note: true,
      createdAt: true,
      author: PERSON,
      targets: {
        orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
        select: { id: true, targetId: true, targetName: true, unit: true, valueBefore: true, valueAfter: true },
      },
    },
    take: HISTORY_MAX,
  });
  return rows.map((r) => ({
    id: r.id,
    status: toProjectStatus(r.status),
    note: r.note,
    createdAt: r.createdAt.toISOString(),
    author: r.author,
    targets: r.targets.map((t) => ({ id: t.id, targetId: t.targetId, name: t.targetName, unit: t.unit, before: t.valueBefore, after: t.valueAfter })),
  }));
}

async function loadNotes(projectId: string): Promise<ProjectNoteItem[]> {
  const rows = await db.spaceProjectNote.findMany({
    where: { projectId, kind: "LEARNING" },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { id: true, title: true, body: true, createdAt: true, updatedAt: true, author: PERSON },
    take: HISTORY_MAX,
  });
  return rows.map((r) => ({ ...r, kind: "LEARNING" as const }));
}

async function loadDiscovery(session: AuthzSession, projectId: string): Promise<ProjectDiscoveryItem[]> {
  const rows = await db.workItem.findMany({
    where: { AND: [readableWorkItemWhere(session), { discoveryProjectId: projectId }] },
    select: {
      id: true,
      title: true,
      taskNumber: true,
      intake: true,
      createdAt: true,
      discoveryImpact: true,
      discoveryReach: true,
      discoveryEffort: true,
      reporter: PERSON,
      space: { select: { key: true } },
    },
    orderBy: { createdAt: "desc" },
    take: DISCOVERY_MAX,
  });
  return rows
    .map((r) => {
      const { discoveryImpact: impact, discoveryReach: reach, discoveryEffort: effort } = r;
      const priority = impact !== null && reach !== null && effort !== null ? discoveryPriority({ impact, reach, effort }) : null;
      return {
        id: r.id,
        key: r.taskNumber && r.space ? `${r.space.key}-${r.taskNumber}` : "",
        title: r.title,
        intake: r.intake,
        priority,
        impact,
        reach,
        effort,
        reporter: r.reporter,
        createdAt: r.createdAt.toISOString(),
      };
    })
    .sort(compareDiscoveryRows);
}

/** 3 tab Check-in / Learnings / Discovery của trang dự án + cờ quyền (server action ghi kiểm lại). */
export async function getProjectActivity(input: { projectId: string }): Promise<ProjectActivityData> {
  const session = await requireAuth();
  const { projectId } = parseInput(z.strictObject({ projectId: idSchema }), input);
  const { project, access, canEdit } = await loadProjectAccess(session, projectId);
  const [checkIns, notes, discovery, space, weekly] = await Promise.all([
    loadCheckIns(project.id),
    loadNotes(project.id),
    loadDiscovery(session, project.id),
    db.space.findUnique({ where: { id: project.spaceId }, select: { key: true } }),
    loadWeekly(session, project, vnToday(), null),
  ]);
  return {
    weekly,
    checkIns,
    notes,
    discovery,
    canCheckIn: canEdit,
    canModerateNotes: access.canEdit,
    currentUserId: session.user.id,
    hasSpaceDiscovery: space !== null && !isFeedbackBoardSpaceKey(space.key),
  };
}

// ---------- Check-in ----------

const checkInSchema = z.strictObject({
  projectId: idSchema,
  status: z.string().refine(isCheckInStatus, "Chọn trạng thái check-in"),
  note: z.string().max(CHECK_IN_NOTE_MAX, `Ghi chú tối đa ${CHECK_IN_NOTE_MAX} ký tự`).nullish(),
  targets: z
    .array(
      z.strictObject({
        targetId: idSchema,
        value: z
          .number({ error: "Số mới phải là số" })
          .refine((v) => Number.isFinite(v), "Số mới không hợp lệ")
          .refine((v) => !(Math.abs(v) > CHECK_IN_NUMBER_MAX), "Số mới quá lớn")
          .refine((v) => !(Math.abs(v) <= CHECK_IN_NUMBER_MAX) || isValidCheckInValue(v), "Số mới tối đa 2 chữ số thập phân"),
      }),
    )
    .max(50)
    .optional(),
});

/**
 * Check-in dự án: ghi lịch sử + đổi số thực tế các chỉ tiêu có nhập + đặt trạng thái dự án = trạng thái vừa chọn. Ghi chú ≤ 280 ký
 * tự (kiểm cả ở đây, không chỉ ô nhập). Không có quyền → "Bạn không có quyền check-in dự án này".
 */
export async function createProjectCheckIn(input: CreateProjectCheckInInput): Promise<{ id: string }> {
  const session = await requireAuth();
  const data = parseInput(checkInSchema, input);
  const { project, canEdit } = await loadProjectAccess(session, data.projectId);
  if (!canEdit) throw new ActionError(NO_CHECK_IN);
  const note = data.note?.trim() || null;
  const status = toProjectStatus(data.status);

  const id = await db.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "space_project" WHERE id = ${project.id} FOR UPDATE`;
    if (!locked[0]) throw new ActionError("Dự án không tồn tại hoặc đã bị xoá");
    const inputs = data.targets ?? [];
    const current: CurrentTarget[] =
      inputs.length === 0
        ? []
        : await tx.$queryRaw<CurrentTarget[]>`
            SELECT id, name, unit, actual, "sortOrder" FROM "space_project_target"
            WHERE "projectId" = ${project.id} AND id IN (${Prisma.join(inputs.map((t) => t.targetId))})
            FOR UPDATE`;
    const plan = planCheckInTargets(current, inputs);
    if (!plan.ok) throw new ActionError(plan.error);
    // Giờ lấy SAU khi khoá → check-in sau luôn có createdAt mới hơn → trạng thái dự án theo check-in tạo sau cùng.
    const now = new Date();
    const checkIn = await tx.spaceProjectCheckIn.create({
      data: {
        projectId: project.id,
        authorId: session.user.id,
        status,
        note,
        createdAt: now,
        targets: { create: plan.rows.map((r) => ({ ...r })) },
      },
      select: { id: true },
    });
    for (const row of plan.rows) {
      await tx.spaceProjectTarget.update({ where: { id: row.targetId }, data: { actual: row.valueAfter, updatedById: session.user.id } });
    }
    await tx.spaceProject.update({ where: { id: project.id }, data: { status, statusUpdatedAt: now } });
    return checkIn.id;
  });

  changed(project.spaceId);
  // Bộ nhớ công ty: Check-in.md của dự án (lỗi chỉ ghi log).
  await importSafely("check-in", () => syncProjectMemory(project.id, ["checkin"]));
  return { id };
}

// ---------- Check-in tuần + plan tuần sau (EXC-1758) ----------

const ymdOf = (date: Date): Ymd => date.toISOString().slice(0, 10);
const keyOf = (taskNumber: number | null, space: { key: string } | null) => (taskNumber && space ? `${space.key}-${taskNumber}` : "");

/** Select check-in tuần; US trong plan lọc theo quyền đọc của người xem (không lộ việc có mức bảo mật). */
const weeklySelect = (session: AuthzSession) =>
  ({
    id: true,
    weekStart: true,
    status: true,
    direction: true,
    createdAt: true,
    updatedAt: true,
    createdBy: PERSON,
    updatedBy: PERSON,
    targets: {
      orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
      select: { id: true, targetId: true, targetName: true, unit: true, planned: true, actualBefore: true, actualAfter: true, nextIncrease: true, status: true },
    },
    planItems: {
      where: { workItem: readableWorkItemWhere(session) },
      select: { workItem: { select: { id: true, title: true, taskNumber: true, status: true, space: { select: { key: true } } } } },
    },
    notes: { where: { kind: "LEARNING" }, orderBy: { createdAt: "asc" }, take: 1, select: { body: true } },
  }) as const satisfies Prisma.ProjectWeeklyCheckInSelect;

type WeeklyRow = Prisma.ProjectWeeklyCheckInGetPayload<{ select: ReturnType<typeof weeklySelect> }>;

function toWeeklyItem(r: WeeklyRow, sprintLabel: string): ProjectWeeklyCheckInItem {
  return {
    id: r.id,
    weekStart: ymdOf(r.weekStart),
    status: r.status && isCheckInStatus(r.status) ? r.status : null,
    direction: r.direction,
    updatedAt: r.updatedAt.toISOString(),
    author: r.createdBy,
    updatedBy: r.updatedBy,
    targets: r.targets.map((t) => ({
      id: t.id,
      name: t.targetName,
      unit: t.unit,
      planned: t.planned,
      actualBefore: t.actualBefore,
      actualAfter: t.actualAfter,
      nextIncrease: t.nextIncrease,
      status: toCheckInStatus(t.status),
    })),
    planItems: r.planItems
      .map((p) => ({ id: p.workItem.id, key: keyOf(p.workItem.taskNumber, p.workItem.space), title: p.workItem.title, done: p.workItem.status === "DONE" }))
      .sort((a, b) => a.key.localeCompare(b.key, "vi", { numeric: true })),
    learning: r.notes[0]?.body ?? null,
    supplementedOn: supplementedOn(ymdOf(r.weekStart), r.createdAt),
    sprintLabel,
  };
}

const toStored = (r: { weekStart: Date; targets: StoredWeeklyCheckIn["targets"] }): StoredWeeklyCheckIn => ({ weekStart: ymdOf(r.weekStart), targets: r.targets });

/** US / Task của dự án (con trực tiếp của các Epic của dự án) người xem đọc được, đã vào làm (không phải mục Discovery). Bỏ Bug (spec mục 7). */
function projectTasksWhere(session: AuthzSession, projectId: string): Prisma.WorkItemWhereInput {
  return {
    AND: [
      readableWorkItemWhere(session),
      IN_DELIVERY,
      { parent: { projectGroup: { projectId }, workItemType: { name: EPIC_TYPE_NAME } } },
      { workItemType: { OR: WEEKLY_TASK_TYPES.map((name) => ({ name: { equals: name, mode: "insensitive" as const } })) } },
    ],
  };
}

const SPRINTS_MAX = 100;

/** Sprint quanh tuần đang xét: còn chạy tới gần tuần này (hoặc chưa có ngày kết thúc) + sprint đang chạy (dự phòng của sprintForWeek). */
async function spaceSprints(spaceId: string, weekStart: Ymd) {
  const cutoff = parseDateOnly(addDays(weekStart, -14));
  const rows = await db.sprint.findMany({
    where: { AND: [{ spaceId }, { OR: [{ status: "ACTIVE" }, { endDate: null }, ...(cutoff ? [{ endDate: { gte: cutoff } }] : [])] }] },
    orderBy: [{ startDate: "desc" }, { id: "desc" }],
    take: SPRINTS_MAX,
    select: { id: true, name: true, status: true, startDate: true, endDate: true },
  });
  return rows.map((s) => ({ ...s, startDate: s.startDate ? ymdOf(s.startDate) : null, endDate: s.endDate ? ymdOf(s.endDate) : null }));
}

const PROJECT_TASKS_MAX = 500;

const SPRINT_DATES_SELECT = { id: true, name: true, status: true, startDate: true, endDate: true } as const;

type SprintDatesRow = { id: string; name: string; status: string; startDate: Date | null; endDate: Date | null };

function sprintDates(s: SprintDatesRow): SprintLike {
  return { ...s, startDate: s.startDate ? ymdOf(s.startDate) : null, endDate: s.endDate ? ymdOf(s.endDate) : null };
}

/**
 * Dữ liệu tab Check-in cho tuần `selected` (null = tuần đang chạy). Tuần đã qua: không có sprint tuần sau (US không tự chuyển, G3) và số
 * đầu tuần nối theo check-in trước / sau gần nhất (EXC-1948 mục 9).
 */
async function loadWeekly(session: AuthzSession, project: { id: string; spaceId: string }, today: Ymd, selected: Ymd | null): Promise<ProjectWeeklyData> {
  const running = weekOf(today);
  const week = selected ? weekOf(selected) : running;
  const past = week.weekStart < running.weekStart;
  const [checkIns, targets, sprints, tasks, info] = await Promise.all([
    db.projectWeeklyCheckIn.findMany({
      where: { projectId: project.id },
      orderBy: { weekStart: "desc" },
      select: weeklySelect(session),
      take: HISTORY_MAX,
    }),
    db.spaceProjectTarget.findMany({
      where: { projectId: project.id },
      orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
      select: { id: true, name: true, unit: true, target: true, actual: true, status: true, sortOrder: true },
    }),
    // Tuần đã qua không cần sprint tuần sau (G3 EXC-1948) → khỏi đọc sprint của space.
    past ? [] : spaceSprints(project.spaceId, week.weekStart),
    db.workItem.findMany({
      where: projectTasksWhere(session, project.id),
      select: {
        id: true,
        title: true,
        taskNumber: true,
        status: true,
        sprintId: true,
        workItemType: { select: { name: true } },
        space: { select: { key: true } },
        sprint: { select: SPRINT_DATES_SELECT },
        sprintHistory: { select: { sprint: { select: SPRINT_DATES_SELECT } } },
      },
      orderBy: [{ taskNumber: "asc" }, { id: "asc" }],
      take: PROJECT_TASKS_MAX,
    }),
    db.spaceProject.findUnique({ where: { id: project.id }, select: { status: true, createdAt: true } }),
  ]);
  const currentRow = checkIns.find((c) => ymdOf(c.weekStart) === week.weekStart) ?? null;
  const previousRow = checkIns.find((c) => ymdOf(c.weekStart) < week.weekStart) ?? null;
  // checkIns mới nhất trước → tuần sau gần nhất là dòng cuối cùng còn mới hơn tuần đang xem.
  const nextRow = checkIns.filter((c) => ymdOf(c.weekStart) > week.weekStart).at(-1) ?? null;
  const runningRow = checkIns.find((c) => ymdOf(c.weekStart) === running.weekStart) ?? null;
  const weeks = weekOptions(today, info ? vnYmd(info.createdAt) : null, new Set(checkIns.map((c) => ymdOf(c.weekStart))));
  const nextSprint = past ? null : sprintForWeek(sprints, week.nextWeekStart, { openOnly: true, fallbackActive: false });
  const planned = new Set(currentRow?.planItems.map((p) => p.workItem.id) ?? []);
  const toTask = (t: (typeof tasks)[number]): ProjectWeeklyTask => ({
    id: t.id,
    key: keyOf(t.taskNumber, t.space),
    title: t.title,
    typeLabel: taskTypeLabel(t.workItemType?.name),
    done: t.status === "DONE",
    inNextSprint: nextSprint !== null && t.sprintId === nextSprint.id,
  });
  // EXC-2034: việc từng ở bất kỳ sprint nào trùng tuần (theo lịch sử sprint của việc, mọi space, sprint đã đóng vẫn tính) — trước
  // đây chỉ lấy 1 sprint của space chứa dự án nên tuần cũ hay ra rỗng.
  const taskSources = tasks.map((t) => ({
    task: t,
    sprint: t.sprint ? sprintDates(t.sprint) : null,
    sprintHistory: t.sprintHistory.map((h) => ({ sprint: sprintDates(h.sprint) })),
  }));
  const inWeek = weekSprintTasks(taskSources, { weekStart: week.weekStart, nextWeekStart: week.nextWeekStart, started: week.weekStart <= today });
  // EXC-2042: tên sprint của từng tuần ở ô "Tuần" và "Check-in trước đây" — cùng nguồn + luật với bước 2 để hai chỗ khớp nhau.
  const sprintLabels = weekSprintLabels(taskSources, [...weeks.map((w) => w.weekStart), ...checkIns.map((c) => ymdOf(c.weekStart))], today);
  const labelOf = (weekStart: Ymd) => sprintLabels.get(weekStart) ?? "";
  const toItem = (r: WeeklyRow) => toWeeklyItem(r, labelOf(ymdOf(r.weekStart)));
  return {
    weekStart: week.weekStart,
    nextWeekStart: week.nextWeekStart,
    runningWeekStart: running.weekStart,
    writable: weeks.some((w) => w.weekStart === week.weekStart),
    weeks: weeks.map((w) => ({ ...w, sprintLabel: labelOf(w.weekStart) })),
    current: currentRow ? toItem(currentRow) : null,
    history: checkIns.filter((c) => c !== runningRow).map(toItem),
    targets: buildWeeklyTargetRows({
      weekStart: week.weekStart,
      targets,
      current: currentRow ? toStored(currentRow) : null,
      previous: previousRow ? toStored(previousRow) : null,
      next: nextRow ? toStored(nextRow) : null,
      past,
    }),
    weekSprints: inWeek.sprints,
    weekTasks: inWeek.tasks.map((x) => toTask(x.task)),
    nextSprint: nextSprint ? { id: nextSprint.id, name: nextSprint.name } : null,
    candidates: tasks.filter((t) => !isClosedStatus(t.status) || planned.has(t.id)).map(toTask),
    projectStatus: toProjectStatus(info?.status),
  };
}

/**
 * Check-in tuần của 1 tuần (ô "Tuần" ở tab Check-in, EXC-1948) — ai xem được dự án đều đọc được; cờ ghi (`writable` + canCheckIn của
 * getProjectActivity) chỉ để ẩn nút, saveProjectWeeklyCheckIn kiểm lại.
 */
export async function getProjectWeeklyCheckIn(input: { projectId: string; weekStart: string }): Promise<ProjectWeeklyData> {
  const session = await requireAuth();
  const data = parseInput(z.strictObject({ projectId: idSchema, weekStart: z.string().refine(isYmd, INVALID_WEEK_ERROR) }), input);
  const { project } = await loadProjectAccess(session, data.projectId);
  const today = vnToday();
  if (!isWeekStart(data.weekStart) || data.weekStart > weekOf(today).weekStart) throw new ActionError(INVALID_WEEK_ERROR);
  return loadWeekly(session, project, today, data.weekStart);
}

const weeklyNumber = z
  .number({ error: "Số phải là số" })
  .refine((v) => Number.isFinite(v), "Số không hợp lệ")
  .refine((v) => !(Math.abs(v) > CHECK_IN_NUMBER_MAX), "Số quá lớn")
  .refine((v) => !(Math.abs(v) <= CHECK_IN_NUMBER_MAX) || isValidCheckInValue(v), "Số tối đa 2 chữ số thập phân");

const weeklySchema = z.strictObject({
  projectId: idSchema,
  weekStart: z.string().refine(isYmd, "Tuần không hợp lệ"),
  status: z.string().refine(isCheckInStatus, "Trạng thái không hợp lệ").nullish(),
  targets: z
    .array(
      z.strictObject({
        targetId: idSchema,
        planned: weeklyNumber.refine((v) => v >= 0, "Số đặt tuần này phải từ 0 trở lên").nullable(),
        actualAfter: weeklyNumber.nullable(),
        nextIncrease: weeklyNumber.refine((v) => v >= 0, "Mức tăng phải từ 0 trở lên"),
        // EXC-1828: không bắt buộc — bỏ trống thì giữ trạng thái đang có của chỉ tiêu.
        status: z.string().refine(isCheckInStatus, "Trạng thái chỉ tiêu không hợp lệ").nullish(),
      }),
    )
    .max(50),
  learning: z.string().max(WEEKLY_LEARNING_MAX, `Learning tối đa ${WEEKLY_LEARNING_MAX} ký tự`).nullish(),
  direction: z
    .string()
    .trim()
    .min(1, "Nhập định hướng tuần sau")
    .max(WEEKLY_DIRECTION_MAX, `Định hướng tối đa ${WEEKLY_DIRECTION_MAX} ký tự`),
  planItemIds: z.array(idSchema).max(WEEKLY_PLAN_ITEMS_MAX, `Chọn tối đa ${WEEKLY_PLAN_ITEMS_MAX} việc cho tuần sau`),
});

/**
 * Gửi check-in tuần + plan tuần sau (EXC-1758). Mỗi (dự án, tuần) 1 dòng: gửi lại = sửa, người gửi sau ghi đè. EXC-1948: nhận tuần đang
 * chạy hoặc 4 tuần đã qua gần nhất (không trước tuần tạo dự án); tuần đã qua không chuyển US vào sprint, và chỉ đổi số / trạng thái chỉ
 * tiêu + trạng thái dự án khi chưa có check-in tuần mới hơn. Ghi trong 1
 * transaction (khoá hàng dự án như check-in cũ): số từng chỉ tiêu + mức tăng tuần sau (bắt buộc đủ mọi chỉ tiêu), định hướng, US chọn,
 * Learning (bảng Learnings của dự án, gắn check-in), số mới → số thực tế chỉ tiêu, trạng thái dự án (nếu chọn). Sau đó đưa US chưa xong
 * vào sprint tuần sau (việc không đưa được — vd thiếu quyền sửa việc — vẫn nằm trong plan, báo lại ở `failed`).
 */
export async function saveProjectWeeklyCheckIn(input: SaveProjectWeeklyCheckInInput): Promise<SaveProjectWeeklyCheckInResult> {
  const session = await requireAuth();
  const data = parseInput(weeklySchema, input);
  const { project, canEdit } = await loadProjectAccess(session, data.projectId);
  if (!canEdit) throw new ActionError(NO_CHECK_IN);
  const today = vnToday();
  const info = await db.spaceProject.findUnique({ where: { id: project.id }, select: { createdAt: true } });
  const weekError = weekWriteError(data.weekStart, today, info ? vnYmd(info.createdAt) : null);
  if (weekError) throw new ActionError(weekError);
  const week = weekOf(data.weekStart);
  const past = week.weekStart < weekOf(today).weekStart;
  const weekDate = parseDateOnly(week.weekStart);
  if (!weekDate) throw new ActionError(WEEK_CHANGED_ERROR);

  const requested = [...new Set(data.planItemIds)];
  const existingPlan = await db.projectWeeklyPlanItem.findMany({
    where: { checkIn: { projectId: project.id, weekStart: weekDate } },
    select: { workItemId: true },
  });
  const existingIds = existingPlan.map((p) => p.workItemId);
  const [planItems, readableExisting] = await Promise.all([
    requested.length === 0
      ? []
      : db.workItem.findMany({
          where: { AND: [projectTasksWhere(session, project.id), { id: { in: requested } }] },
          select: { id: true, status: true, sprintId: true, taskNumber: true, space: { select: { key: true } } },
        }),
    existingIds.length === 0
      ? []
      : db.workItem.findMany({ where: { AND: [readableWorkItemWhere(session), { id: { in: existingIds } }] }, select: { id: true } }),
  ]);
  const readableSet = new Set(readableExisting.map((r) => r.id));
  const resolved = resolvePlanItemIds({
    requested,
    valid: new Set(planItems.map((p) => p.id)),
    existing: existingIds,
    hidden: new Set(existingIds.filter((id) => !readableSet.has(id))),
  });
  if (!resolved.ok) throw new ActionError(resolved.error);
  const planIds = resolved.ids;

  const status = data.status && isCheckInStatus(data.status) ? data.status : null;
  const learning = data.learning?.trim() || null;
  const learningChanged = { value: false };

  const id = await db.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "space_project" WHERE id = ${project.id} FOR UPDATE`;
    if (!locked[0]) throw new ActionError("Dự án không tồn tại hoặc đã bị xoá");
    const targets = await tx.$queryRaw<WeeklyTargetSource[]>`
      SELECT id, name, unit, target, actual, status, "sortOrder" FROM "space_project_target" WHERE "projectId" = ${project.id} FOR UPDATE`;
    const storedSelect = {
      id: true,
      weekStart: true,
      targets: { select: { targetId: true, planned: true, actualBefore: true, actualAfter: true, nextIncrease: true, status: true } },
    } as const;
    const [existing, previous, next] = await Promise.all([
      tx.projectWeeklyCheckIn.findUnique({ where: { projectId_weekStart: { projectId: project.id, weekStart: weekDate } }, select: storedSelect }),
      tx.projectWeeklyCheckIn.findFirst({
        where: { projectId: project.id, weekStart: { lt: weekDate } },
        orderBy: { weekStart: "desc" },
        select: storedSelect,
      }),
      tx.projectWeeklyCheckIn.findFirst({
        where: { projectId: project.id, weekStart: { gt: weekDate } },
        orderBy: { weekStart: "asc" },
        select: storedSelect,
      }),
    ]);
    const rows = buildWeeklyTargetRows({
      weekStart: week.weekStart,
      targets,
      current: existing ? toStored(existing) : null,
      previous: previous ? toStored(previous) : null,
      next: next ? toStored(next) : null,
      past,
    });
    // G2: đã có check-in tuần mới hơn → tuần này chỉ lưu lại, không đè số / trạng thái đang có (số mới hơn thắng).
    const live = updatesLiveNumbers(week.weekStart, next ? ymdOf(next.weekStart) : null);
    const plan = planWeeklyWrite(rows, targets, data.targets, { live });
    if (!plan.ok) throw new ActionError(plan.error);

    const checkIn = existing
      ? await tx.projectWeeklyCheckIn.update({
          where: { id: existing.id },
          data: { direction: data.direction, status, updatedById: session.user.id },
          select: { id: true },
        })
      : await tx.projectWeeklyCheckIn.create({
          data: { projectId: project.id, weekStart: weekDate, direction: data.direction, status, createdById: session.user.id, updatedById: session.user.id },
          select: { id: true },
        });
    await tx.projectWeeklyTarget.deleteMany({ where: { checkInId: checkIn.id } });
    if (plan.rows.length > 0) {
      await tx.projectWeeklyTarget.createMany({
        data: plan.rows.map((r) => ({
          checkInId: checkIn.id,
          targetId: r.targetId,
          targetName: r.targetName,
          unit: r.unit,
          planned: r.planned,
          actualBefore: r.actualBefore,
          actualAfter: r.actualAfter,
          nextIncrease: r.nextIncrease,
          status: r.status,
          sortOrder: r.sortOrder,
        })),
      });
    }
    await tx.projectWeeklyPlanItem.deleteMany({ where: { checkInId: checkIn.id } });
    if (planIds.length > 0) {
      await tx.projectWeeklyPlanItem.createMany({ data: planIds.map((workItemId) => ({ checkInId: checkIn.id, workItemId })) });
    }

    const note = await tx.spaceProjectNote.findFirst({ where: { weeklyCheckInId: checkIn.id, kind: "LEARNING" }, select: { id: true, body: true } });
    if (learning && note) {
      if (note.body !== learning) {
        await tx.spaceProjectNote.update({ where: { id: note.id }, data: { body: learning } });
        learningChanged.value = true;
      }
    } else if (learning) {
      await tx.spaceProjectNote.create({
        data: {
          projectId: project.id,
          authorId: session.user.id,
          kind: "LEARNING",
          title: weeklyLearningTitle(week.weekStart),
          body: learning,
          weeklyCheckInId: checkIn.id,
        },
      });
      learningChanged.value = true;
    } else if (note) {
      // Xoá chữ ở bước 3 = bỏ Learning của tuần này.
      await tx.spaceProjectNote.delete({ where: { id: note.id } });
      learningChanged.value = true;
    }

    // Số mới vẫn ghi vào số thực tế chỉ tiêu (như check-in cũ) — BXH dự án đọc từ đây. Trạng thái chỉ tiêu (EXC-1828) chỉ ghi khi có
    // chọn; bỏ trống giữ trạng thái cũ. Không tự đổi trạng thái dự án theo chỉ tiêu (G2, G5).
    for (const row of plan.rows) {
      if (!row.writeActual && !row.writeStatus) continue;
      await tx.spaceProjectTarget.update({
        where: { id: row.targetId },
        data: { ...(row.writeActual ? { actual: row.actualAfter } : {}), ...(row.writeStatus ? { status: row.status } : {}), updatedById: session.user.id },
      });
    }
    if (live) {
      await tx.spaceProject.update({
        where: { id: project.id },
        data: { ...(status ? { status } : {}), statusUpdatedAt: new Date() },
      });
    }
    return checkIn.id;
  });

  // G1: US chọn cho tuần sau → sprint tuần sau (chưa có sprint: ở lại Backlog). Việc đã xong / đã ở sẵn sprint đó bỏ qua.
  // EXC-1948 G3: tuần đã qua chỉ lưu danh sách US, không chuyển vào sprint.
  const sprints = past ? [] : await spaceSprints(project.spaceId, week.nextWeekStart);
  const nextSprint = past ? null : sprintForWeek(sprints, week.nextWeekStart, { openOnly: true, fallbackActive: false });
  let moved = 0;
  const failed: string[] = [];
  if (nextSprint) {
    for (const item of planItems) {
      if (isClosedStatus(item.status) || item.sprintId === nextSprint.id) continue;
      try {
        await moveToSprint(item.id, nextSprint.id);
        moved += 1;
      } catch (err) {
        if (!(err instanceof ActionError)) throw err;
        failed.push(`${keyOf(item.taskNumber, item.space) || "Việc"}: ${err.message}`);
      }
    }
  }

  changed(project.spaceId);
  revalidatePath("/leaderboard");
  if (learningChanged.value) await importSafely("bài học", () => syncProjectMemory(project.id, ["learning"]));
  return { id, nextSprint: nextSprint ? { id: nextSprint.id, name: nextSprint.name } : null, moved, failed };
}

// ---------- Learnings ----------

const noteTitle = z.string().trim().min(1, "Nhập tiêu đề").max(GOAL_NOTE_TITLE_MAX, `Tiêu đề tối đa ${GOAL_NOTE_TITLE_MAX} ký tự`);
const noteBody = z.string().max(GOAL_NOTE_BODY_MAX, `Nội dung tối đa ${GOAL_NOTE_BODY_MAX} ký tự`);

const createNoteSchema = z.strictObject({ projectId: idSchema, title: noteTitle, body: noteBody.nullish() });
const updateNoteSchema = z.strictObject({ id: idSchema, title: noteTitle.optional(), body: noteBody.nullish() });

/** Thêm Learning: PIC, người tạo, admin space (người sửa được dự án). */
export async function createProjectNote(input: { projectId: string; title: string; body?: string | null }): Promise<{ id: string }> {
  const session = await requireAuth();
  const data = parseInput(createNoteSchema, input);
  const { project, canEdit } = await loadProjectAccess(session, data.projectId);
  if (!canEdit) throw new ActionError(NO_NOTE_WRITE);
  const note = await db.spaceProjectNote.create({
    data: { projectId: project.id, authorId: session.user.id, kind: "LEARNING", title: data.title, body: data.body?.trim() || null },
    select: { id: true },
  });
  changed(project.spaceId);
  await importSafely("bài học", () => syncProjectMemory(project.id, ["learning"]));
  return note;
}

/** Learning người gọi sửa / xoá được: tác giả, hoặc "Sửa việc của người khác" trong space (admin space). */
async function loadNoteForWrite(session: AuthzSession, id: string) {
  const note = await db.spaceProjectNote.findUnique({ where: { id }, select: { id: true, projectId: true, authorId: true } });
  if (!note) throw new ActionError(NOTE_NOT_FOUND);
  const { project, access } = await loadProjectAccess(session, note.projectId);
  if (note.authorId !== session.user.id && !access.canEdit) throw new ActionError(NO_NOTE_MODIFY);
  return { note, project };
}

export async function updateProjectNote(input: { id: string; title?: string; body?: string | null }): Promise<void> {
  const session = await requireAuth();
  const data = parseInput(updateNoteSchema, input);
  const { note, project } = await loadNoteForWrite(session, data.id);
  await db.spaceProjectNote.update({
    where: { id: note.id },
    data: {
      ...(data.title !== undefined ? { title: data.title } : {}),
      ...(data.body !== undefined ? { body: data.body?.trim() || null } : {}),
    },
  });
  changed(project.spaceId);
  await importSafely("bài học", () => syncProjectMemory(project.id, ["learning"]));
}

export async function deleteProjectNote(input: { id: string }): Promise<void> {
  const session = await requireAuth();
  const { id } = parseInput(z.strictObject({ id: idSchema }), input);
  const { note, project } = await loadNoteForWrite(session, id);
  await db.spaceProjectNote.delete({ where: { id: note.id } });
  changed(project.spaceId);
  await importSafely("bài học", () => syncProjectMemory(project.id, ["learning"]));
}
