"use server";

import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { ActionError } from "@/lib/action-error";
import { assertWorkItemAccess } from "@/lib/authz";
import { WORK_ITEM_NOT_FOUND } from "@/lib/work-item-access";
import { DEMO_VIDEO_ACTIVITY_FIELD, demoVideoActivityValue, parseDemoVideoChoice } from "@/lib/agent/demo-video-model";

// Ô "Quay video demo" trong Details của panel việc (lib/agent/demo-video-model.ts). Xem được việc → thấy; đổi = quyền sửa việc như các ô
// khác (assertWorkItemAccess "edit"). API agent KHÔNG có đường ghi ô này (bot chỉ đọc — GET /tasks/KEY-12 demoVideo).

export async function getWorkItemDemoVideo(workItemId: string): Promise<{ demoVideo: boolean }> {
  const session = await requireAuth();
  const target = await assertWorkItemAccess(session, workItemId, "read");
  const item = await db.workItem.findUnique({ where: { id: target.id }, select: { demoVideo: true } });
  if (!item) throw new ActionError(WORK_ITEM_NOT_FOUND);
  return { demoVideo: item.demoVideo };
}

/** Người chọn "on" (Quay) / "off" (Không quay). Có đổi → ghi lịch sử việc. Trả giá trị đã lưu. */
export async function setWorkItemDemoVideo(workItemId: string, choice: unknown): Promise<{ demoVideo: boolean }> {
  const session = await requireAuth();
  const next = parseDemoVideoChoice(choice);
  if (next === null) throw new ActionError("Lựa chọn không hợp lệ");
  const target = await assertWorkItemAccess(session, workItemId, "edit");
  const current = await db.workItem.findUnique({ where: { id: target.id }, select: { demoVideo: true } });
  if (!current) throw new ActionError(WORK_ITEM_NOT_FOUND);
  if (current.demoVideo === next) return { demoVideo: next };
  await db.workItem.update({ where: { id: target.id }, data: { demoVideo: next } });
  await db.taskActivity
    .create({
      data: {
        workItemId: target.id,
        userId: session.user.id,
        field: DEMO_VIDEO_ACTIVITY_FIELD,
        oldValue: demoVideoActivityValue(current.demoVideo),
        newValue: demoVideoActivityValue(next),
      },
    })
    .catch((err: unknown) => console.error("[demo-video] không ghi được lịch sử việc:", target.id, err));
  return { demoVideo: next };
}
