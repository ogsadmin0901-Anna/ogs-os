"use server";

import { z } from "zod";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { requireAuth } from "@/lib/require-auth";
import { parseInput } from "@/lib/validations/goal";
import { calendarWeekStart, isYmd, vnToday, type Ymd } from "@/lib/calendar-time";
import { requireCalendarAccess, resolveCalendarPerson } from "@/lib/time-block-access";
import { loadWeekTasks } from "@/lib/work-week/tasks";
import { loadPersonGoalProjects } from "@/lib/team-week/weekly-goal";
import { buildGoalProject, goalWorkItemIds, sortByProjectName, type PersonWeeklyGoal } from "@/lib/team-week/weekly-goal-model";

// Hộp thoại "Goal tuần" của 1 người (EXC-1797 mục 5) — mở từ tab Toàn đội và dải "Goal tuần" của Calendar. Xem Goal tuần của ai: như
// xem lịch người đó (resolveCalendarPerson — cùng space / Admin, giữ quyền 2 tab). Dự án / US lọc theo quyền đọc của người xem
// (src/lib/team-week/weekly-goal.ts). Việc trong tuần lấy đúng như tab Toàn đội (loadWeekTasks chế độ "sprint").

const PERSON_NOT_FOUND = "Không tìm thấy người này";

const schema = z.strictObject({
  person: z.string().trim().min(1).max(40),
  /** EXC-1877: chỉ 1 dự án (bấm định hướng của nhóm dự án ở Toàn đội). */
  projectId: z.string().trim().min(1).max(40).optional(),
  weekStart: z
    .string()
    .refine(isYmd, "Ngày không hợp lệ")
    .refine((v) => {
      const year = Number(v.slice(0, 4));
      return year >= 2000 && year <= 2100;
    }, "Chỉ hỗ trợ từ năm 2000 đến 2100"),
});

export async function getPersonWeeklyGoal(input: { person: string; weekStart: Ymd; projectId?: string }): Promise<PersonWeeklyGoal> {
  const parsed = parseInput(schema, input);
  const access = await requireCalendarAccess();
  const personId = await resolveCalendarPerson(access, parsed.person);
  const session = await requireAuth();
  const now = new Date();
  const weekStart = calendarWeekStart(parsed.weekStart);
  const [person, week] = await Promise.all([
    db.user.findUnique({ where: { id: personId }, select: { id: true, name: true, avatarUrl: true } }),
    loadWeekTasks(access, personId, weekStart, vnToday(now), now),
  ]);
  if (!person) throw new ActionError(PERSON_NOT_FOUND);
  const projectId = parsed.projectId ?? null;
  // Dự án không đọc được / không thuộc người này → danh sách rỗng (lọc ở loadPersonGoalProjects), không lộ tên.
  const sources = await loadPersonGoalProjects(session, weekStart, personId, goalWorkItemIds(week.tasks), projectId);
  return { person, weekStart, projectId, projects: sortByProjectName(sources.map((s) => buildGoalProject(s, personId))) };
}
