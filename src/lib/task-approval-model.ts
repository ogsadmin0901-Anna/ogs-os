import { isHrFinSpaceType } from "@/lib/hr-fin/hr-fin-model";

// Duyệt việc 2 cấp (OGS-172) — luật THUẦN (không import db), dùng chung server + client. Test: task-approval-model.test.ts.
//   - Trình (OGS-153 "Gửi duyệt"): việc → Chờ duyệt (IN_REVIEW). Việc thường chờ cấp 1 (Manager = Người duyệt chọn lúc Trình).
//     HR & FIN, việc chưa có Người duyệt, hoặc Người duyệt là CEO / Quản trị → bỏ cấp 1, chờ cấp 2 (CEO) ngay.
//   - Duyệt cấp 1 (Người duyệt hoặc CEO / Quản trị): Người duyệt → việc vẫn Chờ duyệt, chờ CEO; CEO / Quản trị → chốt luôn (ghi dòng cấp 2).
//   - Duyệt cấp 2 (CEO / Quản trị) → Hoàn thành. Trả sửa (cấp nào cũng vậy, bắt buộc lý do) → Đang làm.
//   - Người làm không tự duyệt ở cấp nào. Bot AI không duyệt. Việc của Agent AI không theo luật này.
//   - Cấp đang chờ KHÔNG lưu cột: suy ra từ các dòng task_approvals của vòng hiện tại (decided_at sau lần gần nhất việc vào Chờ duyệt).
//   - Khoá máy chủ: mọi đường khác đưa Chờ duyệt → Hoàn thành (Board, đổi hàng loạt, PATCH API, MCP, Bug liên kết) chỉ CEO / Quản trị.

export type ApprovalLevel = 1 | 2;
export const APPROVAL_LEVEL_MANAGER: ApprovalLevel = 1;
export const APPROVAL_LEVEL_CEO: ApprovalLevel = 2;

export type ApprovalDecisionValue = "APPROVED" | "CHANGES_REQUESTED";

/**
 * Vai trò được duyệt cấp CEO. Quản trị (enum ADMIN / role isAdmin) cũng được. OGS-201 (Anna 21/12): CEO V6.3 (v63_ceo — quyền "Duyệt
 * cuối" task.approve_final) duyệt được kể cả việc FIN (HR & FIN trình thẳng cấp CEO). OGS-226 (bỏ vai cũ): chỉ còn nhận CEO V6.3 — vai CEO
 * cũ ("ceo") không còn được nhận. Cùng danh sách CEO_ROLE_KEYS của OGS-171.
 */
export const APPROVAL_CEO_ROLE_KEYS: readonly string[] = ["v63_ceo"];

/** Có vai trò CEO V6.3 không — không tính Quản trị. */
export function hasCeoApprovalRole(roleKeys: readonly string[]): boolean {
  return roleKeys.some((k) => APPROVAL_CEO_ROLE_KEYS.includes(k));
}

export const COMMENT_BODY_MAX = 5000;
export const RESULT_TEXT_MAX = 2000;
export const RESULT_LINKS_MAX = 10;

// i18n-ignore — câu gốc server ném (bảng dịch: src/i18n/server-error-sources.ts)
export const TASK_APPROVAL_MSG = {
  stale: "Việc đã thay đổi, tải lại",
  selfApprove: "Người làm không tự duyệt việc của mình",
  selfReviewer: "Người duyệt không được là chính người làm",
  level1Denied: "Chỉ Người duyệt đã chọn, CEO hoặc Quản trị được duyệt cấp 1",
  level2Denied: "Chỉ CEO hoặc Quản trị được duyệt cấp CEO",
  lockedDone: "Việc đang chờ duyệt — chỉ CEO hoặc Quản trị được chuyển sang Hoàn thành (dùng nút Duyệt trong khung chi tiết việc)",
  agentTask: "Việc của Agent AI không theo luồng duyệt 2 cấp",
  submitDenied: "Chỉ người làm hoặc người có quyền sửa việc được trình",
  commentEmpty: "Nhập nội dung bình luận",
  commentTooLong: "Bình luận tối đa 5000 ký tự",
  resultEmpty: "Nhập kết quả hoặc link kết quả",
  resultTooLong: "Kết quả tối đa 2000 ký tự",
  resultLinksTooMany: "Tối đa 10 link kết quả",
} as const;

// ---------- Người bấm ----------

export interface ApprovalActor {
  id: string;
  /** Vai trò ceo hoặc Quản trị (enum ADMIN / role isAdmin). */
  isCeo: boolean;
  /** Bot AI — không duyệt được ở cấp nào. */
  isAgent: boolean;
}

// ---------- Cấp đang chờ ----------

export interface ApprovalRecord {
  level: number;
  decision: string;
  approverId: string;
  decidedAt: Date | string;
}

export interface ApprovalSubject {
  status: string;
  /** Loại space của việc ("HR_FIN" = Finance / People — trình thẳng CEO). */
  spaceType: string | null | undefined;
  /** Người duyệt chọn lúc Trình (Manager cấp 1). */
  reviewerId: string | null | undefined;
  /** Người duyệt là CEO / Quản trị → bỏ cấp 1. */
  reviewerIsCeo: boolean;
}

const ms = (v: Date | string) => new Date(v).getTime();

/** Việc bỏ cấp 1, trình thẳng CEO: HR & FIN, chưa có Người duyệt (dữ liệu cũ), hoặc Người duyệt là CEO / Quản trị. */
export function skipsManagerLevel(subject: Pick<ApprovalSubject, "spaceType" | "reviewerId" | "reviewerIsCeo">): boolean {
  return isHrFinSpaceType(subject.spaceType) || !subject.reviewerId || subject.reviewerIsCeo;
}

/** Dòng duyệt của vòng hiện tại: quyết SAU lần gần nhất việc vào Chờ duyệt (chưa có lịch sử → mọi dòng), xếp cũ → mới. */
export function currentRoundRecords<T extends ApprovalRecord>(records: readonly T[], submittedAt: Date | string | null | undefined): T[] {
  const from = submittedAt ? ms(submittedAt) : Number.NEGATIVE_INFINITY;
  return records.filter((r) => ms(r.decidedAt) > from).sort((a, b) => ms(a.decidedAt) - ms(b.decidedAt));
}

/**
 * Cấp đang chờ: 1 / 2, hoặc null khi việc không ở Chờ duyệt hay vòng đã chốt (đã có dòng Trả sửa / dòng cấp 2 — chỉ còn chờ đổi trạng thái,
 * người thứ hai bấm cùng lúc sẽ nhận "Việc đã thay đổi, tải lại").
 */
export function pendingApprovalLevel(subject: ApprovalSubject, round: readonly ApprovalRecord[]): ApprovalLevel | null {
  if (subject.status !== "IN_REVIEW") return null;
  if (round.some((r) => r.decision === "CHANGES_REQUESTED" || r.level === APPROVAL_LEVEL_CEO)) return null;
  if (skipsManagerLevel(subject)) return APPROVAL_LEVEL_CEO;
  return round.some((r) => r.level === APPROVAL_LEVEL_MANAGER && r.decision === "APPROVED") ? APPROVAL_LEVEL_CEO : APPROVAL_LEVEL_MANAGER;
}

// ---------- Ai được quyết ----------

export interface ApprovalDecideInput {
  actor: ApprovalActor;
  /** Người làm / Người duyệt ĐANG CÓ trong DB. */
  assigneeId: string | null | undefined;
  reviewerId: string | null | undefined;
}

/** Lỗi khi bấm Duyệt / Trả sửa ở cấp đang chờ (null = được). Cấp null → việc đã đổi. */
export function approvalDecideError(level: ApprovalLevel | null, input: ApprovalDecideInput): string | null {
  if (level === null) return TASK_APPROVAL_MSG.stale;
  const denied = level === APPROVAL_LEVEL_MANAGER ? TASK_APPROVAL_MSG.level1Denied : TASK_APPROVAL_MSG.level2Denied;
  if (input.actor.isAgent) return denied;
  if (input.assigneeId && input.actor.id === input.assigneeId) return TASK_APPROVAL_MSG.selfApprove;
  if (input.actor.isCeo) return null;
  if (level === APPROVAL_LEVEL_MANAGER && !!input.reviewerId && input.actor.id === input.reviewerId) return null;
  return denied;
}

export const canDecideApproval = (level: ApprovalLevel | null, input: ApprovalDecideInput): boolean => approvalDecideError(level, input) === null;

/** Bấm Duyệt: cấp ghi + trạng thái sau. CEO / Quản trị duyệt lúc đang chờ cấp 1 → chốt luôn (ghi 1 dòng cấp 2). */
export function approveOutcome(level: ApprovalLevel, actorIsCeo: boolean): { level: ApprovalLevel; toStatus: "IN_REVIEW" | "DONE" } {
  if (level === APPROVAL_LEVEL_CEO || actorIsCeo) return { level: APPROVAL_LEVEL_CEO, toStatus: "DONE" };
  return { level: APPROVAL_LEVEL_MANAGER, toStatus: "IN_REVIEW" };
}

/**
 * Khoá máy chủ (spec mục 5): Chờ duyệt → Hoàn thành ngoài nút Duyệt chỉ CEO / Quản trị (không phải bot, không phải người làm). Việc của
 * Agent AI không khoá. Người làm xét theo giá trị ĐANG CÓ (trước bản sửa). null = cho qua.
 */
export function approvalLockError(input: {
  fromStatus: string | null | undefined;
  toStatus: string;
  assigneeId: string | null | undefined;
  assigneeIsAgent: boolean;
  actor: ApprovalActor;
}): string | null {
  if (input.fromStatus !== "IN_REVIEW" || input.toStatus !== "DONE") return null;
  if (input.assigneeIsAgent) return null;
  if (input.actor.isAgent || !input.actor.isCeo) return TASK_APPROVAL_MSG.lockedDone;
  if (input.assigneeId && input.actor.id === input.assigneeId) return TASK_APPROVAL_MSG.selfApprove;
  return null;
}

// ---------- Trình ----------

/** Người duyệt lúc Trình: việc thường bắt buộc chọn; HR & FIN không phải chọn. Không được là chính người làm. */
export function submitReviewerError(input: {
  spaceType: string | null | undefined;
  reviewerId: string | null | undefined;
  assigneeId: string | null | undefined;
  /** Câu lỗi khi việc thường chưa chọn Người duyệt (TASK_REVIEW_MSG.needReviewer). */
  needReviewer: string;
}): string | null {
  if (!input.reviewerId) return isHrFinSpaceType(input.spaceType) ? null : input.needReviewer;
  if (input.assigneeId && input.reviewerId === input.assigneeId) return TASK_APPROVAL_MSG.selfReviewer;
  return null;
}

// ---------- Khối "Duyệt 2 cấp" ----------

export type ApprovalStepState = "pending" | "waiting" | "approved" | "skipped";

export interface ApprovalStep {
  level: ApprovalLevel;
  state: ApprovalStepState;
  /** Người đã duyệt (approved) — id. */
  approverId: string | null;
  decidedAt: Date | string | null;
}

/**
 * 2 dòng của khối duyệt (chỉ dùng khi việc đang Chờ duyệt): Cấp 1 · Manager — Chờ / Đã duyệt / Bỏ qua (HR & FIN, trình thẳng CEO, CEO đã
 * chốt); Cấp 2 · CEO — Chờ (đang chờ) / Chờ (sau cấp 1) / Đã duyệt.
 */
export function approvalSteps(subject: ApprovalSubject, round: readonly ApprovalRecord[]): [ApprovalStep, ApprovalStep] {
  const pending = pendingApprovalLevel(subject, round);
  const approved = (level: ApprovalLevel) => [...round].reverse().find((r) => r.level === level && r.decision === "APPROVED") ?? null;
  const l1 = approved(APPROVAL_LEVEL_MANAGER);
  const l2 = approved(APPROVAL_LEVEL_CEO);
  const step1: ApprovalStep = l1
    ? { level: 1, state: "approved", approverId: l1.approverId, decidedAt: l1.decidedAt }
    : { level: 1, state: skipsManagerLevel(subject) || l2 ? "skipped" : pending === 1 ? "pending" : "waiting", approverId: null, decidedAt: null };
  const step2: ApprovalStep = l2
    ? { level: 2, state: "approved", approverId: l2.approverId, decidedAt: l2.decidedAt }
    : { level: 2, state: pending === 2 ? "pending" : "waiting", approverId: null, decidedAt: null };
  return [step1, step2];
}

// ---------- Bình luận / kết quả (API) ----------

/** Nội dung bình luận sau khi cắt khoảng trắng, hoặc câu lỗi. */
export function commentBodyError(body: string | null | undefined): string | null {
  const trimmed = (body ?? "").trim();
  if (!trimmed) return TASK_APPROVAL_MSG.commentEmpty;
  if (trimmed.length > COMMENT_BODY_MAX) return TASK_APPROVAL_MSG.commentTooLong;
  return null;
}

/** Kết quả (chữ + link): ít nhất 1 trong 2. Link được kiểm ở lớp gọi (normalizeEvidenceLink). */
export function resultInputError(input: { text?: string | null; links?: readonly string[] | null }): string | null {
  const text = (input.text ?? "").trim();
  const links = (input.links ?? []).map((l) => l.trim()).filter(Boolean);
  if (!text && links.length === 0) return TASK_APPROVAL_MSG.resultEmpty;
  if (text.length > RESULT_TEXT_MAX) return TASK_APPROVAL_MSG.resultTooLong;
  if (links.length > RESULT_LINKS_MAX) return TASK_APPROVAL_MSG.resultLinksTooMany;
  return null;
}

// ---------- Thông báo ----------

/** "TASK-0042 <tên>"; chưa có mã TASK → chỉ tên (OGS-331: không hiện khoá KEY-n, không để khoảng trắng thừa). */
const codeTitle = (code: string, title: string) => (code ? `${code} ${title}` : title);

// i18n-ignore — nội dung thông báo lưu DB
export const APPROVAL_NOTICE = {
  ceoTitle: (code: string, title: string) => `Chờ CEO duyệt: ${codeTitle(code, title)}`.slice(0, 255),
  ceoMessage: (actor: string) => `${actor} đã duyệt cấp 1. Mở việc để bấm “Duyệt” hoặc “Trả sửa”.`,
  submitCeoMessage: (actor: string) => `${actor} đã trình việc (trình thẳng CEO). Mở việc để bấm “Duyệt” hoặc “Trả sửa”.`,
} as const;
