"use server";

import { revalidatePath } from "next/cache";
import { requireAuth } from "@/lib/require-auth";
import { assertWorkItemAccess } from "@/lib/authz";
import { parseInput } from "@/lib/validations/goal";
import { waitingInputSchema, type WorkWaiting } from "@/lib/work-waiting-model";
import { assertWaitingAllowed, resolveWaitingUser, writeWorkItemWaiting } from "@/lib/work-waiting-server";

// OGS-311 — "Đang chờ" của việc: đặt / sửa (chi tiết việc, sửa nhanh trên dòng việc) và "Đã nhận" (xoá cả 3 ô). Quyền = đúng quyền sửa
// việc đang có (assertWorkItemAccess "edit"). Ghi lịch sử việc. Luật: src/lib/work-waiting-model.ts.

/** Đặt / sửa trạng thái chờ. Ô trống = không có; cả 3 ô trống = như "Đã nhận". Trả trạng thái sau khi lưu (null = không chờ). */
export async function setWorkItemWaiting(workItemId: string, input: unknown): Promise<WorkWaiting | null> {
  const session = await requireAuth();
  const target = await assertWorkItemAccess(session, workItemId, "edit");
  const value = parseInput(waitingInputSchema, input);
  await assertWaitingAllowed(target.id);
  const user = await resolveWaitingUser(value.userId);
  const saved = await writeWorkItemWaiting(session.user.id, target.id, value, user);
  if (target.spaceId) revalidatePath(`/spaces/${target.spaceId}`);
  return saved;
}

/** "Đã nhận": xoá cả 3 ô (Đang chờ ai, Chờ gì, Ngày follow-up). Lịch sử vẫn giữ. */
export async function clearWorkItemWaiting(workItemId: string): Promise<void> {
  const session = await requireAuth();
  const target = await assertWorkItemAccess(session, workItemId, "edit");
  await writeWorkItemWaiting(session.user.id, target.id, null, null);
  if (target.spaceId) revalidatePath(`/spaces/${target.spaceId}`);
}
