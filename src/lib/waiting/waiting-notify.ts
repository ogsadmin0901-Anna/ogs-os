import "server-only";
import { db } from "@/lib/db";
import { createNotification } from "@/lib/notify";
import { ITEM_FACTS_SELECT, codeReviewFactsOf, personFact, PERSON_SELECT, SUB_FACTS_SELECT } from "@/lib/waiting/waiting-facts";
import {
  codeReviewNoticeTitle,
  codeReviewResponsible,
  humanStepNoticeMessage,
  humanStepNoticeTitle,
  planProposalNoticeTitle,
  planProposalReviewer,
} from "@/lib/waiting/waiting-model";
import { activePerson, designatedApproverOf } from "@/lib/agent/step-doers";
import type { TaskRef } from "@/lib/agent/task-ref-model";
import { planProposalWhere, planReviewHref } from "@/lib/waiting/waiting-where";
import { userTaskParts } from "@/lib/work-item-task-code";

// Báo người khi việc vào bước chờ NGƯỜI ("Chờ tôi" — lib/waiting/waiting-model.ts chọn người). Gọi SAU khi đã lưu; lỗi chỉ ghi log —
// không bao giờ làm hỏng việc đổi trạng thái của bot. Không báo chính người vừa đổi.

export interface WaitingTarget {
  workItemId: string;
  subtaskId?: string;
}

const workItemHref = (spaceId: string | null, workItemId: string) => (spaceId ? `/spaces/${spaceId}/work-items/${workItemId}` : null);

const refOf = ({ workItemId, subtaskId }: WaitingTarget): TaskRef =>
  subtaskId ? { kind: "subtask", id: subtaskId, parentId: workItemId, spaceId: null } : { kind: "workItem", id: workItemId, spaceId: null };

/** Việc + subtask (nếu có) với các trường chọn người. null = không còn. */
async function loadTarget({ workItemId, subtaskId }: WaitingTarget) {
  const [item, sub] = await Promise.all([
    db.workItem.findUnique({ where: { id: workItemId }, select: { title: true, taskCode: true, spaceId: true, ...ITEM_FACTS_SELECT } }),
    subtaskId ? db.subtask.findFirst({ where: { id: subtaskId, workItemId }, select: { title: true, ...SUB_FACTS_SELECT } }) : null,
  ]);
  if (!item || (subtaskId && !sub)) return null;
  return { item, sub };
}

/**
 * Việc / subtask vừa sang "Chờ duyệt code" (ai:cho-duyet-code) → "Chờ bạn duyệt code: TASK-#### <tên>" cho người phải duyệt. `code` (khoá
 * KEY-n) chỉ để ghi log — tiêu đề lấy mã TASK từ DB (OGS-331).
 */
export async function notifyCodeReview(target: WaitingTarget, actorId: string | null, code: string): Promise<void> {
  try {
    const [loaded, designatedId] = await Promise.all([loadTarget(target), designatedApproverOf(refOf(target))]);
    if (!loaded) return;
    const { item, sub } = loaded;
    // Quy trình chỉ định người duyệt (owner Q1) → báo người đó; không thì người phụ trách / PIC / người tạo như cũ.
    const userId = codeReviewResponsible({ ...codeReviewFactsOf(item, sub, actorId), designatedId });
    if (!userId) return;
    await createNotification({
      userId,
      type: "agent_code_review",
      title: codeReviewNoticeTitle(userTaskParts(item, sub)),
      message: "Agent đã làm xong và các bước kiểm đã đạt. Mở việc, xem thay đổi rồi bấm “Duyệt code” hoặc “Góp ý”.",
      link: workItemHref(item.spaceId, target.workItemId),
    });
  } catch (err) {
    console.error("[waiting-code-review]", code, err);
  }
}

/** Bước NGƯỜI tự thêm của quy trình (tên, hướng dẫn, người được chỉ định — null = người phụ trách việc). */
export interface HumanStepNotice {
  title: string;
  instructions: string;
  personId: string | null;
}

/**
 * Việc / subtask vừa sang bước NGƯỜI (ai:cho-nguoi), hoặc bước đổi người làm khi việc đang chờ → "TASK-#### chờ bạn: <bước> — <tên việc>"
 * (OGS-331: mã TASK, `code` chỉ để ghi log) cho người làm bước (thông báo loại agent_human_step): người được chỉ định còn làm việc, không thì người phụ trách việc (luật Duyệt code).
 */
export async function notifyHumanStep(target: WaitingTarget, actorId: string | null, code: string, step: HumanStepNotice): Promise<void> {
  try {
    const [loaded, designatedId] = await Promise.all([loadTarget(target), activePerson(step.personId)]);
    if (!loaded) return;
    const { item, sub } = loaded;
    const userId = codeReviewResponsible({ ...codeReviewFactsOf(item, sub, actorId), designatedId });
    if (!userId) return;
    await createNotification({
      userId,
      type: "agent_human_step",
      title: humanStepNoticeTitle(userTaskParts(item, sub), step.title),
      message: humanStepNoticeMessage(step.instructions),
      link: workItemHref(item.spaceId, target.workItemId),
    });
  } catch (err) {
    console.error("[waiting-human-step]", code, err);
  }
}

/** Agent PO vừa nộp đề xuất (plan → cho-duyet) → PIC dự án: "Agent PO đề xuất N việc chờ bạn duyệt — <dự án>" (N > 0). */
export async function notifyPlanProposals(projectId: string, actorId: string | null): Promise<void> {
  try {
    const project = await db.spaceProject.findUnique({
      where: { id: projectId },
      select: { name: true, spaceId: true, owner: PERSON_SELECT },
    });
    if (!project) return;
    const userId = planProposalReviewer(personFact(project.owner), actorId);
    if (!userId) return;
    const count = await db.workItem.count({ where: planProposalWhere([projectId]) });
    if (count === 0) return;
    await createNotification({
      userId,
      type: "agent_plan_proposal",
      title: planProposalNoticeTitle(count, project.name),
      message: "Mở trang dự án để duyệt, góp ý hoặc bỏ từng việc Agent PO đề xuất. Việc chưa duyệt thì Agent chưa làm.",
      link: planReviewHref(project.spaceId, projectId),
    });
  } catch (err) {
    console.error("[waiting-plan-proposal]", projectId, err);
  }
}
