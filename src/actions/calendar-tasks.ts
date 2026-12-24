"use server";

import { closeSubtaskPipelineOnDone } from "@/lib/agent/close-on-done";
import { revalidatePath } from "next/cache";
import type { WorkItemStatus } from "@prisma/client";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { updateWorkItem } from "@/actions/work-items";
import { parentCloseOffer } from "@/lib/parent-close";
import type { ParentCloseOffer } from "@/lib/parent-close-model";
import { requireAuth } from "@/lib/require-auth";
import { logSubtaskChanges } from "@/lib/subtask-activity";
import { parseInput } from "@/lib/validations/goal";
import { calendarTaskDetailSchema, calendarTaskStatusSchema } from "@/lib/validations/time-block";
import { requireCalendarAccess } from "@/lib/time-block-access";
import {
  buildCalendarTaskDetail,
  canEditCalendarTask,
  findTaskEvents,
  loadCalendarTask,
  TASK_READ_ONLY,
} from "@/lib/calendar-task-detail";
import type { CalendarTaskDetail, CalendarTaskPlan, CalendarTaskRef } from "@/lib/time-block-types";
import { SUBTASK_STATUSES } from "@/lib/work-item-status";
import { schedulePush } from "@/lib/google/os-push";

// Việc trên Calendar cá nhân: xem tiến độ / checklist / Ước lượng – Đã làm – Còn lại – Sắp tới, đổi
// trạng thái việc và tick checklist (subtask). Server action = endpoint POST public → mọi hàm tự validate (zod) +
// kiểm quyền: xem = space của việc truy cập được + security level; sửa = việc của mình ("Sửa việc của mình") hoặc
// "Sửa việc của người khác" của space đó (canEditCalendarTask).
// Truy vấn: src/lib/calendar-task-detail.ts · số liệu thời gian: src/lib/time-block-task-minutes.ts.

const CALENDAR_PATH = "/calendar";

/** Chi tiết 1 việc (work item / subtask). */
export async function getCalendarTaskDetail(input: { task: CalendarTaskRef }): Promise<CalendarTaskDetail> {
  const { task } = parseInput(calendarTaskDetailSchema, input);
  const access = await requireCalendarAccess();
  return buildCalendarTaskDetail(access, await loadCalendarTask(access, task));
}

/**
 * Mốc thời gian đã xếp lên Calendar của 1 việc — mục "Kế hoạch" trong panel work item / subtask (Backlog). Thêm / xoá
 * mốc đi qua createTimeBlock / deleteTimeBlock (src/actions/time-blocks.ts) → cùng luật quyền, thông báo, Google Meet.
 */
export async function getCalendarTaskPlan(input: { task: CalendarTaskRef }): Promise<CalendarTaskPlan> {
  const { task } = parseInput(calendarTaskDetailSchema, input);
  const access = await requireCalendarAccess();
  return findTaskEvents(access, await loadCalendarTask(access, task));
}

/** Subtask: ghi thẳng trạng thái + lịch sử subtask (luật quyền đã kiểm ở trên). Lỗi DB → câu dễ hiểu. */
async function writeSubtaskStatus(
  subtask: { id: string; assigneeId: string | null; status: WorkItemStatus },
  status: WorkItemStatus,
  actorId: string,
): Promise<void> {
  try {
    await db.$transaction(async (tx) => {
      await tx.subtask.update({ where: { id: subtask.id }, data: { status } });
      await logSubtaskChanges(tx, subtask.id, actorId, subtask, { status });
    });
    if (status === "DONE" && subtask.status !== "DONE") await closeSubtaskPipelineOnDone(subtask.id, actorId);
  } catch (err) {
    console.error("[calendar-tasks] đổi trạng thái subtask thất bại", err);
    throw new ActionError("Không đổi được trạng thái subtask — hãy tải lại và thử lại");
  }
}

/**
 * Đổi trạng thái (tiến độ) của việc hoặc tick / bỏ tick 1 mục checklist (subtask: DONE ↔ TODO).
 * Work item đi qua updateWorkItem → giữ nguyên lịch sử thay đổi, đồng bộ Bug liên kết, automation, SLA, thông báo.
 * Trả lại chi tiết mới của việc đang xem (`view`, mặc định chính việc vừa đổi).
 */
export async function setCalendarTaskStatus(input: {
  task: CalendarTaskRef;
  status: WorkItemStatus;
  /** Lý do bị chặn khi status = BLOCKED (OGS-35). */
  blockedReason?: string;
  /** Việc đang mở trong popup (vd tick 1 subtask khi đang xem việc cha) — trả chi tiết của việc này. */
  view?: CalendarTaskRef;
}): Promise<CalendarTaskDetail & { parentReadyToClose: ParentCloseOffer | null }> {
  const { task, status, view, blockedReason } = parseInput(calendarTaskStatusSchema, input);
  const access = await requireCalendarAccess();
  const loaded = await loadCalendarTask(access, task);
  if (!(await canEditCalendarTask(access, loaded))) throw new ActionError(TASK_READ_ONLY);

  let parentReadyToClose: ParentCloseOffer | null = null;
  if (loaded.subtask) {
    // Checklist chỉ có 3 trạng thái gốc (OGS-35).
    if (!(SUBTASK_STATUSES as readonly string[]).includes(status)) throw new ActionError("Checklist chỉ có Cần làm / Đang làm / Xong");
    if (loaded.subtask.status !== status) {
      await writeSubtaskStatus(loaded.subtask, status, access.actorId);
      schedulePush([{ kind: "subtask", id: loaded.subtask.id }]); // OGS-217: Xong → xoá sự kiện Google; mở lại → tạo lại.
      // OGS-239: không tự đóng việc cha — tick mục checklist cuối cùng → trả cờ để giao diện hỏi "Đóng luôn việc cha?".
      parentReadyToClose = await parentCloseOffer(await requireAuth(), loaded.item.id, { childBefore: loaded.subtask.status, childAfter: status });
    }
  } else if (loaded.item.status !== status || (status === "BLOCKED" && blockedReason !== undefined)) {
    await updateWorkItem(loaded.item.id, status === "BLOCKED" ? { status, blockedReason: blockedReason ?? null } : { status });
  }
  revalidatePath(`/work-items/${loaded.item.id}`);
  revalidatePath(CALENDAR_PATH);
  // Đọc lại SAU khi ghi (dữ liệu của `loaded` đã cũ).
  return { ...(await buildCalendarTaskDetail(access, await loadCalendarTask(access, view ?? task))), parentReadyToClose };
}
