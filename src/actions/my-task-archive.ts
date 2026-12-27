"use server";

import { z } from "zod";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { ActionError } from "@/lib/action-error";
import { readableWorkItemWhere, WORK_ITEM_NOT_FOUND, workItemDeniedMessage } from "@/lib/authz";
import { parseInput } from "@/lib/validations/goal";
import { deleteWorkItemsBulk } from "@/actions/work-item-delete";
import { deleteSubItem } from "@/actions/work-items";
import type { BulkDeleteSkipReason } from "@/lib/work-item-bulk-delete-model";
import { MY_TASK_DELETE_MSG } from "@/lib/my-work-archive-model";

// OGS-270 — Lưu trữ / Bỏ lưu trữ / Xoá ở màn "Việc của tôi" (/calendar?view=tasks — trượt trái trên điện thoại, menu ⋯ trên máy tính).
//  - Lưu trữ RIÊNG TỪNG NGƯỜI: chỉ ghi / xoá dòng của CHÍNH người gọi trong work_item_archive (không đổi việc, người khác vẫn thấy). Phải xem
//    được việc (cùng luật quyền xem). Lưu trữ lại việc đã lưu trữ / bỏ lưu trữ việc chưa lưu trữ → không lỗi (bấm 2 lần không hỏng).
//  - Xoá: KHÔNG có luật mới — việc đi qua deleteWorkItemsBulk (work-item-delete.ts: cùng luật xoá lẻ removeWorkItem + chặn việc đang chạy
//    dây chuyền AI + không xoá Epic); việc con đi qua deleteSubItem (quyền sửa việc cha). Xoá hẳn, không khôi phục.

const refSchema = z.object({ kind: z.enum(["item", "subtask"]), id: z.string().min(1).max(40) });

type MyTaskRef = z.infer<typeof refSchema>;

/** Lý do xoá bị bỏ qua (deleteWorkItemsBulk) → câu báo cho người dùng. */
const SKIP_MESSAGE: Record<BulkDeleteSkipReason, string> = {
  "not-found": WORK_ITEM_NOT_FOUND,
  "no-permission": workItemDeniedMessage("delete"),
  "in-pipeline": MY_TASK_DELETE_MSG.inPipeline,
  epic: MY_TASK_DELETE_MSG.epic,
  failed: MY_TASK_DELETE_MSG.failed,
};

/** Việc / việc con người gọi xem được — không thì cùng câu "không tồn tại" (không lộ việc có thật). */
async function assertReadable(ref: MyTaskRef, session: Awaited<ReturnType<typeof requireAuth>>): Promise<void> {
  const readable = readableWorkItemWhere(session);
  const found =
    ref.kind === "item"
      ? await db.workItem.findFirst({ where: { AND: [{ id: ref.id }, readable] }, select: { id: true } })
      : await db.subtask.findFirst({ where: { id: ref.id, workItem: readable }, select: { id: true } });
  if (!found) throw new ActionError(WORK_ITEM_NOT_FOUND);
}

/** Lưu trữ (archived = true) / Bỏ lưu trữ (false) 1 việc khỏi "Việc của tôi" của chính người gọi. */
export async function setMyTaskArchived(input: { kind: "item" | "subtask"; id: string; archived: boolean }): Promise<{ archived: boolean }> {
  const session = await requireAuth();
  const { kind, id, archived } = parseInput(refSchema.extend({ archived: z.boolean() }), input);
  await assertReadable({ kind, id }, session);
  const userId = session.user.id;
  const target = kind === "item" ? { workItemId: id } : { subtaskId: id };
  if (archived) await db.workItemArchive.createMany({ data: [{ userId, ...target }], skipDuplicates: true });
  else await db.workItemArchive.deleteMany({ where: { userId, ...target } });
  return { archived };
}

/** Xoá hẳn 1 việc / việc con từ màn Việc của tôi (luật xoá hiện có — xem đầu file). Trả mã việc để báo "Đã xoá …". */
export async function deleteMyTask(input: { kind: "item" | "subtask"; id: string }): Promise<{ id: string }> {
  await requireAuth();
  const ref = parseInput(refSchema, input);
  if (ref.kind === "subtask") {
    await deleteSubItem(ref.id);
    return { id: ref.id };
  }
  const result = await deleteWorkItemsBulk([ref.id]);
  const skipped = result.skipped[0];
  if (skipped) throw new ActionError(SKIP_MESSAGE[skipped.reason]);
  return { id: ref.id };
}
