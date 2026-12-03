"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { assertId, requireGoalEditor } from "@/lib/goal-access";
import { deleteOrphanGoalFiles, goalFileKey } from "@/lib/goal-files";
import { ActionError } from "@/lib/action-error";
import { parseInput } from "@/lib/validations/goal";

/**
 * Đính kèm file của Goal (upload qua /api/upload-goal rồi lưu record Attachment).
 * Quyền: sửa goal (requireGoalEditor — goals.edit, hoặc goals.edit_own khi là PIC / người tạo).
 *
 * KHÔNG tin fileUrl từ client: chỉ nhận URL nằm trong thư mục R2 của CHÍNH goal đó
 * (goals/<goalId>/<file>) — tránh gắn file của module/goal khác rồi "gỡ" để xoá object R2 của họ.
 */

const attachSchema = z.object({
  goalId: z.string().min(1),
  fileName: z.string().min(1).max(255),
  fileUrl: z.string().min(1).max(1000),
  fileSize: z.number().int().nonnegative(),
  mimeType: z.string().max(255),
});

/** Lưu file đã upload (qua /api/upload-goal) vào goal. */
export async function attachGoalFile(input: unknown) {
  const data = parseInput(attachSchema, input);
  const { session } = await requireGoalEditor(data.goalId);
  const key = goalFileKey(data.fileUrl);
  if (!key || !key.startsWith(`goals/${data.goalId}/`)) {
    throw new ActionError("File không hợp lệ — hãy upload lại file cho goal này");
  }
  const att = await db.attachment.create({
    data: {
      goalId: data.goalId,
      fileName: data.fileName,
      fileUrl: data.fileUrl,
      fileSize: data.fileSize,
      mimeType: data.mimeType,
      uploadedById: session.user.id,
    },
  });
  revalidatePath(`/goals/${data.goalId}`);
  return att;
}

/** Gỡ file khỏi goal: xoá object trên R2 (best-effort, chỉ file goal không còn ai dùng) rồi xoá record. */
export async function removeGoalFile(rawId: string) {
  const id = assertId(rawId, "Mã file");
  const att = await db.attachment.findUnique({
    where: { id },
    select: { goalId: true, fileUrl: true },
  });
  if (!att?.goalId) throw new ActionError("Attachment không tồn tại");
  await requireGoalEditor(att.goalId);

  await db.attachment.delete({ where: { id } });
  await deleteOrphanGoalFiles([att.fileUrl]);
  revalidatePath(`/goals/${att.goalId}`);
}
