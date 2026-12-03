"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireGoalEditor } from "@/lib/goal-access";
import {
  meetingSchema,
  setMeetingStatusSchema,
  actionItemSchema,
  setActionStatusSchema, parseInput,
} from "@/lib/validations/goal";
import { createNotification } from "@/lib/notify";
import { ActionError } from "@/lib/action-error";

/**
 * Meeting review goal + action plan. Mọi thao tác = sửa goal (goals.edit, hoặc goals.edit_own khi là PIC / người tạo).
 */
export async function createGoalMeeting(input: unknown) {
  const data = parseInput(meetingSchema, input);
  const { session } = await requireGoalEditor(data.goalId);

  const meeting = await db.goalMeeting.create({
    data: {
      goalId: data.goalId,
      title: data.title,
      scheduledAt: data.scheduledAt,
      slippageReason: data.slippageReason ?? null,
      blockers: data.blockers ?? null,
      notes: data.notes ?? null,
      meetingUrl: data.meetingUrl?.trim() || null,
      createdById: session.user.id,
      attendees: { create: data.attendeeIds.map((userId) => ({ userId })) },
    },
  });

  // 1 createMany thay vì N insert tuần tự.
  const recipients = data.attendeeIds.filter((userId) => userId !== session.user.id);
  if (recipients.length > 0) {
    await db.notification.createMany({
      data: recipients.map((userId) => ({
        userId,
        type: "goal_meeting_scheduled",
        title: "Meeting review goal",
        message: data.title,
        link: `/goals/${data.goalId}`,
      })),
    });
  }

  revalidatePath(`/goals/${data.goalId}`);
  return meeting;
}

export async function setMeetingStatus(input: unknown) {
  const data = parseInput(setMeetingStatusSchema, input);
  const meeting = await db.goalMeeting.findUnique({
    where: { id: data.meetingId },
    select: { goalId: true },
  });
  if (!meeting?.goalId) throw new ActionError("Meeting không tồn tại"); // action này chỉ cho meeting của GOAL (KR dùng setKeyResultMeetingStatus)
  await requireGoalEditor(meeting.goalId);

  const updated = await db.goalMeeting.update({
    where: { id: data.meetingId },
    data: { status: data.status, conclusion: data.conclusion ?? null },
  });
  revalidatePath(`/goals/${meeting.goalId}`);
  return updated;
}

export async function createActionItem(input: unknown) {
  const data = parseInput(actionItemSchema, input);
  const { session } = await requireGoalEditor(data.goalId);
  // Meeting gắn kèm phải thuộc CHÍNH goal này (chặn chèn action vào meeting của goal khác / meeting KR).
  if (data.meetingId) {
    const meeting = await db.goalMeeting.findUnique({ where: { id: data.meetingId }, select: { goalId: true } });
    if (meeting?.goalId !== data.goalId) throw new ActionError("Meeting không thuộc goal này");
  }

  const item = await db.goalActionItem.create({
    data: {
      goalId: data.goalId,
      meetingId: data.meetingId ?? null,
      title: data.title,
      description: data.description ?? null,
      assigneeId: data.assigneeId ?? null,
      dueDate: data.dueDate ?? null,
      createdById: session.user.id,
    },
  });

  if (data.assigneeId && data.assigneeId !== session.user.id) {
    await createNotification({
      userId: data.assigneeId,
      type: "goal_action_assigned",
      title: "Action item mới",
      message: data.title,
      link: `/goals/${data.goalId}`,
    });
  }

  revalidatePath(`/goals/${data.goalId}`);
  return item;
}

export async function setActionItemStatus(input: unknown) {
  const data = parseInput(setActionStatusSchema, input);
  const item = await db.goalActionItem.findUnique({
    where: { id: data.id },
    select: { goalId: true },
  });
  if (!item) throw new ActionError("Action item không tồn tại");
  // Đổi trạng thái action item = sửa goal (người được giao không có quyền sửa goal thì không đổi được).
  await requireGoalEditor(item.goalId);

  const updated = await db.goalActionItem.update({
    where: { id: data.id },
    data: {
      status: data.status,
      completedAt: data.status === "DONE" ? new Date() : null,
    },
  });
  revalidatePath(`/goals/${item.goalId}`);
  return updated;
}
