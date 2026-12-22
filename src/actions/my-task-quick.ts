"use server";

import { z } from "zod";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { ActionError } from "@/lib/action-error";
import { readableWorkItemWhere, WORK_ITEM_NOT_FOUND } from "@/lib/authz";
import { parseInput } from "@/lib/validations/goal";
import { vnToday, type Ymd } from "@/lib/calendar-time";
import { dueValueOf } from "@/lib/work-item-deadline-model";
import { createTaskCore } from "@/lib/tasks/create-task-core";
import { updateSubItem, updateWorkItem } from "@/actions/work-items";
import { MY_TASK_QUICK_MSG, QUICK_NOTE_MAX, postponeDue, postponePatch, quickNoteHtml } from "@/lib/my-task-quick-model";

// OGS-189 — thao tác nhanh trên màn Việc của tôi (luật thuần: src/lib/my-task-quick-model.ts). KHÔNG có luật mới: đổi hạn qua
// updateWorkItem / updateSubItem (quyền sửa việc của space, lịch sử, thông báo); tạo việc qua hàm tạo lõi createTaskCore (Không gian theo
// vai trò, khoá chống trùng — OGS-171). Ô tick dùng nút Hoàn thành 1 chạm (src/actions/complete-task.ts). Lưu ở tấm ⋯ gọi thẳng
// updateWorkItem / updateSubItem từ client.

const idSchema = z.string().min(1).max(40);
const refSchema = z.object({ kind: z.enum(["item", "subtask"]), id: idSchema });

/** Bấm "Dời sang ngày mai" ở tấm ⋯: hạn mới = max(hạn cũ, hôm nay giờ VN) + 1 ngày, giữ giờ. Trả hạn mới. */
export async function postponeMyTask(input: { kind: "item" | "subtask"; id: string }): Promise<{ deadline: Ymd; time: string | null }> {
  const session = await requireAuth();
  const ref = parseInput(refSchema, input);
  const readable = readableWorkItemWhere(session);
  const today = vnToday();
  if (ref.kind === "item") {
    const item = await db.workItem.findFirst({ where: { AND: [{ id: ref.id }, readable] }, select: { id: true, deadline: true, deadlineAt: true } });
    if (!item) throw new ActionError(WORK_ITEM_NOT_FOUND);
    const due = dueValueOf(item);
    const current = { deadline: due.date || null, time: due.time || null };
    await updateWorkItem(item.id, { ...postponePatch(current, today) });
    return postponeDue(current, today);
  }
  const subtask = await db.subtask.findFirst({
    where: { id: ref.id, workItem: readable },
    select: { id: true, deadline: true, workItem: { select: { deadline: true, deadlineAt: true } } },
  });
  if (!subtask) throw new ActionError(WORK_ITEM_NOT_FOUND);
  // Việc con chưa đặt hạn riêng → hạn đang hiện là của việc cha. Việc con chỉ có ngày (không giờ).
  const own = dueValueOf({ deadline: subtask.deadline }).date;
  const current = { deadline: own || dueValueOf(subtask.workItem).date || null, time: null };
  const next = postponeDue(current, today);
  await updateSubItem(subtask.id, { deadline: next.deadline });
  return next;
}

const quickCreateSchema = z.strictObject({
  /** Clients không có ở form nhanh (cần Khách + Nhãn → form đầy đủ). */
  area: z.enum(["INTERNAL", "FINANCE", "PEOPLE"], { error: MY_TASK_QUICK_MSG.clientsNeedFullForm }),
  spaceId: idSchema.optional(),
  title: z.string().trim().min(1, MY_TASK_QUICK_MSG.titleRequired).max(500),
  note: z.string().max(QUICK_NOTE_MAX).optional(),
  priority: z.enum(["CRITICAL", "HIGH", "MEDIUM"]),
  deadline: z.string().max(10).optional(),
  idempotencyKey: z.string().max(100),
});

/**
 * Form "Việc mới" của màn Việc của tôi (nút "+ Việc mới" + nút + của nhóm Không gian). Người làm = người tạo. Lưu qua hàm tạo lõi
 * (Không gian theo vai trò, space thật, chống trùng theo khoá của 1 lần mở form — bấm Lưu 2 lần chỉ ra 1 việc).
 */
export async function quickCreateMyTask(input: unknown): Promise<{ id: string; spaceId: string; code: string }> {
  const session = await requireAuth();
  const { idempotencyKey, note, ...data } = parseInput(quickCreateSchema, input);
  const created = await createTaskCore(
    session,
    {
      area: data.area,
      spaceId: data.spaceId,
      title: data.title,
      description: quickNoteHtml(note),
      priority: data.priority,
      deadline: data.deadline || undefined,
      assigneeId: session.user.id,
    },
    { idempotencyKey },
  );
  return { id: created.id, spaceId: created.spaceId, code: created.code };
}
