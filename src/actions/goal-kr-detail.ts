"use server";

/**
 * Key Result — Meeting review (như goal; KHÔNG action plan / KR con).
 * Chuyển nguyên trạng từ src/actions/discovery-advanced.ts (Discovery đã gỡ — docs/discovery-removal.md):
 * cùng hành vi, cùng luật quyền. CRUD KR nằm ở src/actions/goal-key-results.ts.
 */

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { assertId, canEditKeyResultOf, requireGoalViewer, requireKeyResultEditor } from "@/lib/goal-access";
import { ActionError } from "@/lib/action-error";
import { humanUserWhere } from "@/lib/system-users";

const KR_MEETING_STATUS = new Set(["SCHEDULED", "COMPLETED", "CANCELLED"]);

/** Meeting review của KR + danh sách user (cho picker) — nạp khi mở popup KR. */
export async function getKeyResultDetail(keyResultId: string) {
  const session = await requireGoalViewer();
  const kr = await db.goalKeyResult.findUnique({
    where: { id: assertId(keyResultId, "keyResultId") },
    include: {
      meetings: {
        orderBy: { scheduledAt: "desc" },
        include: {
          createdBy: { select: { id: true, name: true } },
          attendees: { include: { user: { select: { id: true, name: true, avatarUrl: true } } } },
        },
      },
    },
  });
  if (!kr) return null;
  // Người mời họp: không gồm tài khoản hệ thống (admin).
  const users = await db.user.findMany({ where: { locked: false, ...humanUserWhere() }, select: { id: true, name: true, avatarUrl: true }, orderBy: { name: "asc" } });
  // Cùng luật với requireKeyResultEditor (create/delete/đổi trạng thái meeting) → UI không ẩn nút server cho phép.
  const canManage = await canEditKeyResultOf(session, kr);
  return { meetings: kr.meetings, users, canManage };
}

export async function createKeyResultMeeting(data: {
  keyResultId: string;
  title: string;
  scheduledAt: string;
  notes?: string | null;
  blockers?: string | null;
  meetingUrl?: string | null;
  attendeeIds?: string[];
}) {
  // Ai sửa được KR (sửa được goal, hoặc PIC của KR có goals.edit_own) quản lý meeting review — khớp canManage ở getKeyResultDetail.
  const { session, kr } = await requireKeyResultEditor(data.keyResultId);
  const title = data.title?.trim();
  if (!title) throw new ActionError("Nhập tiêu đề buổi review");
  const when = new Date(data.scheduledAt);
  if (Number.isNaN(when.getTime())) throw new ActionError("Ngày giờ không hợp lệ");
  const meeting = await db.goalMeeting.create({
    data: {
      keyResultId: data.keyResultId,
      title,
      scheduledAt: when,
      notes: data.notes?.trim() || null,
      blockers: data.blockers?.trim() || null,
      meetingUrl: data.meetingUrl?.trim() || null,
      createdById: session.user.id,
      attendees: { create: (data.attendeeIds ?? []).map((userId) => ({ userId })) },
    },
  });
  revalidatePath(`/goals/${kr.goalId}`);
  return meeting;
}

export async function setKeyResultMeetingStatus(data: { meetingId: string; status: string; conclusion?: string | null }) {
  const meetingId = assertId(data?.meetingId, "meetingId");
  const m = await db.goalMeeting.findUnique({ where: { id: meetingId }, select: { keyResultId: true, keyResult: { select: { goalId: true } } } });
  if (!m?.keyResult || !m.keyResultId) throw new ActionError("Meeting không tồn tại");
  await requireKeyResultEditor(m.keyResultId);
  const status = KR_MEETING_STATUS.has(data.status) ? (data.status as never) : "SCHEDULED";
  const updated = await db.goalMeeting.update({
    where: { id: meetingId },
    data: { status, conclusion: data.conclusion?.trim() || null },
  });
  revalidatePath(`/goals/${m.keyResult.goalId}`);
  return updated;
}

export async function deleteKeyResultMeeting(rawMeetingId: string) {
  const meetingId = assertId(rawMeetingId, "meetingId");
  const m = await db.goalMeeting.findUnique({ where: { id: meetingId }, select: { keyResultId: true, keyResult: { select: { goalId: true } } } });
  if (!m?.keyResult || !m.keyResultId) return;
  await requireKeyResultEditor(m.keyResultId);
  await db.goalMeeting.delete({ where: { id: meetingId } });
  revalidatePath(`/goals/${m.keyResult.goalId}`);
}
