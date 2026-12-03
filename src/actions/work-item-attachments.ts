"use server";

import { revalidatePath } from "next/cache";
import { DeleteObjectCommand } from "@aws-sdk/client-s3";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { r2, R2_BUCKET } from "@/lib/r2";
import { ActionError } from "@/lib/action-error";
import { assertCanEditWorkItem, assertId, assertWorkItemAccess, isId, readableWorkItemWhere } from "@/lib/authz";
import { MAX_UPLOAD_BYTES } from "@/lib/upload-guard";
import { uploadedFileKey } from "@/lib/upload-route";
import { parseInput } from "@/lib/validations/goal";

// File đính kèm của work item. File được /api/upload-work-item đẩy lên R2 (key `tasks/<workItemId>-<ms>-<tên>`) rồi
// mới gắn ở đây. Quyền (docs/AUTHZ.md):
//  - Xem: xem được item (thành viên space + security level).
//  - Gắn file: quyền SỬA item. Chỉ nhận đúng 5 trường (không spread input) và URL phải là file route upload tạo cho
//    CHÍNH item này (uploadedFileKey).
//  - Xoá: người tải lên (khi còn xem được item); file của người khác = quyền "issue.delete" ("Xoá việc của người
//    khác") của space, kể cả trên việc của mình (ADMIN luôn được).
// File của bug / goal (cùng bảng Attachment) đi qua module riêng, ở đây không đụng tới.

const ATTACHMENT_NOT_FOUND = "File đính kèm không tồn tại hoặc đã bị xoá";
const ATTACHMENT_DELETE_DENIED =
  "Chỉ người tải lên hoặc người có quyền “Xoá việc của người khác” trong space được xoá file này";

const addAttachmentSchema = z.strictObject({
  workItemId: z.string(),
  fileName: z.string().trim().min(1, "Tên file bắt buộc").max(255, "Tên file tối đa 255 ký tự"),
  fileUrl: z.string().max(500, "Đường dẫn file quá dài"),
  fileSize: z.number().int().positive().max(MAX_UPLOAD_BYTES, "File quá lớn"),
  mimeType: z.string().trim().min(1).max(100),
});

export async function getWorkItemAttachments(workItemId: string) {
  const session = await requireAuth();
  if (!isId(workItemId)) return [];
  const visible = await db.workItem.findFirst({
    where: { AND: [{ id: workItemId }, readableWorkItemWhere(session)] },
    select: { id: true },
  });
  if (!visible) return [];
  return db.attachment.findMany({
    where: { workItemId: visible.id },
    include: { uploadedBy: { select: { id: true, name: true } } },
    orderBy: { createdAt: "desc" },
  });
}

export async function addWorkItemAttachment(data: {
  workItemId: string;
  fileName: string;
  fileUrl: string;
  fileSize: number;
  mimeType: string;
}) {
  const session = await requireAuth();
  const input = parseInput(addAttachmentSchema, data);
  const item = await assertWorkItemAccess(session, input.workItemId, "edit");
  if (!uploadedFileKey("workItem", item.id, input.fileUrl)) {
    throw new ActionError("Đường dẫn file không hợp lệ: file phải được tải lên cho chính mục này");
  }
  const attachment = await db.attachment.create({
    data: {
      workItemId: item.id,
      fileName: input.fileName,
      fileUrl: input.fileUrl,
      fileSize: input.fileSize,
      mimeType: input.mimeType,
      uploadedById: session.user.id,
    },
  });
  revalidatePath("/spaces");
  return attachment;
}

/**
 * Xoá object R2 của file vừa gỡ. Key lấy từ URL đã lưu qua uploadedFileKey (đúng tiền tố `tasks/<workItemId>-` của
 * CHÍNH item), không từ input; URL dạng khác (dữ liệu cũ, URL ngoài) → không đụng R2. Dòng khác còn dùng URL → giữ object.
 */
async function removeUploadedObject(workItemId: string, fileUrl: string): Promise<void> {
  const key = uploadedFileKey("workItem", workItemId, fileUrl);
  if (!key) return;
  if ((await db.attachment.count({ where: { fileUrl } })) > 0) return;
  try {
    await r2.send(new DeleteObjectCommand({ Bucket: R2_BUCKET, Key: key }));
  } catch (err) {
    // Dòng DB đã xoá; object mồ côi trên R2 chỉ tốn chỗ, không chặn thao tác của người dùng.
    console.error("[work-item-attachments] Không xoá được object R2", key, err);
  }
}

export async function deleteWorkItemAttachment(id: string) {
  const session = await requireAuth();
  const attachmentId = assertId(id, "Mã file đính kèm");
  const att = await db.attachment.findUnique({
    where: { id: attachmentId },
    select: { id: true, workItemId: true, uploadedById: true, fileUrl: true },
  });
  // File của bug / goal không thuộc module này → báo như không tồn tại.
  if (!att?.workItemId) throw new ActionError(ATTACHMENT_NOT_FOUND);
  const item = await assertWorkItemAccess(session, att.workItemId, "read");
  if (att.uploadedById !== session.user.id) {
    // File của NGƯỜI KHÁC: chỉ quyền "của người khác" — kể cả trên việc của mình ({ spaceId } không kèm cột chủ).
    await assertCanEditWorkItem(session, { spaceId: item.spaceId }, "issue.delete").catch((err: unknown) => {
      if (err instanceof ActionError) throw new ActionError(ATTACHMENT_DELETE_DENIED);
      throw err;
    });
  }

  await db.attachment.delete({ where: { id: att.id } });
  await removeUploadedObject(item.id, att.fileUrl);
  revalidatePath("/spaces");
}
