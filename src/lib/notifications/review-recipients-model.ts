// OGS-301 — luật THUẦN (không db): ai nhận thông báo "đến lượt duyệt" khi việc vào Chờ duyệt / đổi người duyệt lúc đang Chờ duyệt.
// Khớp hàng "Chờ tôi duyệt" (taskWaitsFor ở approval-model.ts, cấp đang chờ ở task-approval-model.ts) cho vòng duyệt mới:
//  - việc có Người duyệt → người đó (như OGS-180);
//  - việc chờ thẳng cấp CEO (HR & FIN, chưa có Người duyệt, hoặc Người duyệt là CEO / Quản trị) và là việc Tài chính / Nhân sự
//    (isFinOrPeopleTask) → mọi người nhận cấp CEO (ceoRecipientIds: vai CEO, chưa ai có → Quản trị), trừ người làm, việc của Agent không tính;
//  - duyệt 2 cấp có Người duyệt là trưởng phòng: chỉ người đó — CEO được báo khi trưởng phòng duyệt xong (finishTaskDecision, giữ như cũ).
// Phần đọc db: src/lib/notifications/task-notify.ts (reviewTurnTargets). Test: review-recipients-model.test.ts.

import { isFinOrPeopleTask } from "@/lib/approvals/approval-model";
import { skipsManagerLevel } from "@/lib/task-approval-model";

export const IN_REVIEW_STATUS = "IN_REVIEW";

/** Thông tin việc (không đổi trong lần lưu) dùng để biết ai thấy việc trong hàng chờ. */
export interface ReviewItemFacts {
  assigneeId: string | null;
  /** Người làm là Agent AI — việc của Agent không vào hàng "Chờ tôi duyệt". */
  assigneeIsAgent: boolean;
  spaceType: string | null | undefined;
  area: string | null | undefined;
  workspace: string | null | undefined;
}

export interface ReviewerFacts {
  id: string | null;
  /** Người duyệt là CEO / Quản trị (ceoFlagsOf) → bỏ cấp trưởng phòng. */
  isCeo: boolean;
}

/** Hàng chờ của cấp CEO có lấy việc này khi không có ai là Người duyệt của nó không (việc Tài chính / Nhân sự, không phải của Agent). */
export const ceoQueueTakesItem = (item: ReviewItemFacts): boolean => !item.assigneeIsAgent && isFinOrPeopleTask(item);

/** Người thấy việc trong hàng "Chờ tôi duyệt" ngay khi việc vừa vào Chờ duyệt (vòng mới, chưa ai duyệt). */
export function reviewQueueRecipients(item: ReviewItemFacts, reviewer: ReviewerFacts, ceoIds: readonly string[]): string[] {
  const out = new Set<string>();
  if (reviewer.id) out.add(reviewer.id);
  const ceoLevel = skipsManagerLevel({ spaceType: item.spaceType, reviewerId: reviewer.id, reviewerIsCeo: reviewer.isCeo });
  if (ceoLevel && ceoQueueTakesItem(item)) {
    for (const id of ceoIds) if (id !== item.assigneeId) out.add(id);
  }
  return [...out];
}

export interface ReviewStatusChange {
  prevStatus: string | null;
  nextStatus: string;
  prevReviewerId: string | null;
  nextReviewerId: string | null;
}

/** Lần lưu này có giao lượt duyệt không: vừa vào Chờ duyệt, hoặc đang Chờ duyệt mà đổi Người duyệt. */
export function isReviewTurn(change: ReviewStatusChange): boolean {
  if (change.nextStatus !== IN_REVIEW_STATUS) return false;
  return change.prevStatus !== IN_REVIEW_STATUS || change.nextReviewerId !== change.prevReviewerId;
}

/**
 * Người nhận thông báo "đến lượt duyệt" của 1 lần lưu. Vào Chờ duyệt → mọi người thấy việc trong hàng chờ. Đổi Người duyệt khi đang Chờ
 * duyệt → chỉ người mới thấy (người duyệt cũ / CEO đã được báo trước đó thì không báo lại). Người thao tác không tự báo mình.
 */
export function reviewTurnRecipients(input: {
  actorId: string;
  change: ReviewStatusChange;
  item: ReviewItemFacts;
  prevReviewer: ReviewerFacts;
  nextReviewer: ReviewerFacts;
  ceoIds: readonly string[];
}): string[] {
  const { change } = input;
  if (!isReviewTurn(change)) return [];
  const now = reviewQueueRecipients(input.item, input.nextReviewer, input.ceoIds);
  const entered = change.prevStatus !== IN_REVIEW_STATUS;
  const before = new Set(entered ? [] : reviewQueueRecipients(input.item, input.prevReviewer, input.ceoIds));
  return now.filter((id) => id !== input.actorId && !before.has(id));
}
