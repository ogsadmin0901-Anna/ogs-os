import "server-only";
import { approveCode, getCodeReview, requestCodeChanges, requestFollowUp } from "@/actions/code-review";
import { completeHumanStep, getHumanStep, returnHumanStep } from "@/actions/human-step";
import { db } from "@/lib/db";
import { MobileApiError } from "@/lib/mobile/api-error";
import {
  parseHumanStepComplete,
  parseHumanStepReturn,
  parseReviewNote,
  toMobileCodeReview,
  toMobileHumanStep,
  type MobileReviewPayload,
} from "@/lib/mobile/review-model";
import type { WorkItemStatus } from "@/lib/mobile/work-item-model";

// Khối "Duyệt code" + "Bước người" của màn chi tiết việc trên Ogs OS App. Chạy TRONG runAsMobileUser (mobileRoute) nên gọi lại
// đúng server action của Web (actions/code-review.ts, actions/human-step.ts) — mọi kiểm quyền (canApprove / canAct), khoá dòng,
// thông báo, lịch sử đều ở đó; ở đây chỉ kiểm body + đổi sang dạng gọn (review-model.ts). Lỗi ActionError → mã HTTP ở errors.ts.

const NOT_FOUND = "Mục này không tồn tại hoặc đã bị xoá";

function toStatus(status: string): WorkItemStatus {
  return status === "IN_PROGRESS" || status === "DONE" ? status : "TODO";
}

/** Khối duyệt code + bước người + trạng thái việc. Không xem được việc → 404 (câu của assertWorkItemAccess, errors.ts). */
export async function getMobileReview(id: string): Promise<MobileReviewPayload> {
  const target = { workItemId: id };
  // Tuần tự: lỗi quyền / không tìm thấy ném ngay ở action đầu, không bắn 2 truy vấn thừa.
  const codeReview = await getCodeReview(target);
  const [humanStep, row] = await Promise.all([
    getHumanStep(target),
    db.workItem.findUnique({ where: { id }, select: { status: true } }),
  ]);
  if (!row) throw new MobileApiError(404, NOT_FOUND);
  return {
    status: toStatus(row.status),
    codeReview: codeReview ? toMobileCodeReview(codeReview) : null,
    humanStep: humanStep ? toMobileHumanStep(humanStep) : null,
  };
}

export async function approveMobileCode(id: string): Promise<MobileReviewPayload> {
  await approveCode({ workItemId: id });
  return getMobileReview(id);
}

export async function requestMobileCodeChanges(id: string, body: Record<string, unknown>): Promise<MobileReviewPayload> {
  await requestCodeChanges({ workItemId: id, note: parseReviewNote(body) });
  return getMobileReview(id);
}

export async function requestMobileFollowUp(id: string, body: Record<string, unknown>): Promise<MobileReviewPayload> {
  await requestFollowUp({ workItemId: id, note: parseReviewNote(body) });
  return getMobileReview(id);
}

export async function completeMobileHumanStep(id: string, body: Record<string, unknown>): Promise<MobileReviewPayload> {
  const { step, note } = parseHumanStepComplete(body);
  await completeHumanStep({ workItemId: id, step, note });
  return getMobileReview(id);
}

export async function returnMobileHumanStep(id: string, body: Record<string, unknown>): Promise<MobileReviewPayload> {
  const { step, to, note } = parseHumanStepReturn(body);
  await returnHumanStep({ workItemId: id, step, to, note });
  return getMobileReview(id);
}
