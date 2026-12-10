"use server";

import { z } from "zod";
import { ActionError, isActionError } from "@/lib/action-error";
import { db } from "@/lib/db";
import { WORK_LINKS_MAX } from "@/lib/validations/work-item";
import { parseInput } from "@/lib/validations/goal";
import { evidenceCommentHtml, evidenceErrors, resultLinksWithEvidence, EVIDENCE_LINK_MAX, EVIDENCE_NOTE_MAX } from "@/lib/work-evidence-model";
import { addComment } from "./comments";
import { updateWorkItem } from "./work-items";

// "Thêm bằng chứng" trên Chi tiết việc (điện thoại — OGS-64): lưu thành bình luận của việc / subtask, mở đầu bằng nhãn "Bằng
// chứng" (src/lib/work-evidence-model.ts). Quyền = quyền bình luận (addComment: xem được việc + "comment.create" của space).
// Có link + là việc → ghi thêm vào "Link kết quả" (OGS-35) qua updateWorkItem (kiểm quyền sửa việc). Không sửa được → chỉ bình luận.

const evidenceSchema = z.object(
  {
    task: z.object(
      {
        kind: z.enum(["item", "subtask"], "Loại công việc không hợp lệ"),
        id: z.string("Mã không hợp lệ").min(1, "Mã không hợp lệ").max(40, "Mã không hợp lệ"),
      },
      "Thiếu công việc",
    ),
    note: z.string("Ghi chú không hợp lệ").max(EVIDENCE_NOTE_MAX + 200, `Ghi chú tối đa ${EVIDENCE_NOTE_MAX} ký tự`).nullish(),
    link: z.string("Link không hợp lệ").max(EVIDENCE_LINK_MAX + 200, `Link tối đa ${EVIDENCE_LINK_MAX} ký tự`).nullish(),
  },
  "Thiếu nội dung bằng chứng",
);

export async function addWorkEvidence(input: {
  task: { kind: "item" | "subtask"; id: string };
  note?: string | null;
  link?: string | null;
}): Promise<{ id: string; resultLinkSaved: boolean }> {
  const { task, note, link } = parseInput(evidenceSchema, input);
  const errors = evidenceErrors({ note, link });
  const first = errors.form ?? errors.note ?? errors.link;
  if (first) throw new ActionError(first);
  const parent = task.kind === "item" ? { workItemId: task.id } : { subtaskId: task.id };
  const comment = await addComment({ content: evidenceCommentHtml({ note, link }), ...parent });
  return { id: comment.id, resultLinkSaved: task.kind === "item" ? await appendResultLink(task.id, link) : false };
}

/**
 * Ghi link vào "Link kết quả" của việc (đã qua quyền xem ở addComment; updateWorkItem kiểm quyền sửa). Mọi lỗi → bỏ qua (bình
 * luận đã lưu — báo lỗi sẽ khiến người dùng bấm gửi lại, sinh bình luận trùng).
 */
async function appendResultLink(workItemId: string, link: string | null | undefined): Promise<boolean> {
  if (!link?.trim()) return false;
  try {
    const row = await db.workItem.findUnique({ where: { id: workItemId }, select: { resultLinks: true } });
    const next = row ? resultLinksWithEvidence(row.resultLinks, link, WORK_LINKS_MAX) : null;
    if (!next) return false;
    await updateWorkItem(workItemId, { resultLinks: next });
    return true;
  } catch (err) {
    if (!isActionError(err)) console.error("[work-evidence] ghi Link kết quả lỗi", err);
    return false;
  }
}
