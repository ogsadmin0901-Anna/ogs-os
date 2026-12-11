import { escapeHtml } from "@/lib/plain-html";
import { EVIDENCE_LINK_MAX, EVIDENCE_NOTE_MAX, normalizeEvidenceLink } from "@/lib/work-evidence-model";

// Luồng "Gửi duyệt" của task người (OGS-153) — luật THUẦN (không import db), dùng chung server + client. Test: task-review-model.test.ts.
//   - Áp dụng: việc có Người duyệt (reviewerId), người làm không phải Agent, space không phải HR & FIN (HR & FIN giữ tab Phê duyệt riêng).
//   - Gửi duyệt: người làm / người phụ trách / Admin, kèm ít nhất 1 kết quả (link / file / ghi chú) → Chờ duyệt, báo Người duyệt.
//   - Duyệt (→ Xong) / Yêu cầu sửa (bắt buộc lý do → Đang làm): Người duyệt hoặc Admin hệ thống.
//   - Khoá máy chủ: Chờ duyệt → Xong chỉ Người duyệt / Admin (mọi lối đổi trạng thái — taskReviewLockError).
//   - Dữ liệu: không thêm cột. Kết quả = bình luận "Kết quả" + link vào "Link kết quả"; giờ gửi = lịch sử trạng thái → Chờ duyệt;
//     lý do = bình luận "Yêu cầu sửa: …" của Người duyệt.

/** Loại space không theo luồng này (mẫu "HR & FIN" — OGS-148). So chuỗi: enum SpaceType có thể chưa có giá trị này. */
export const TASK_REVIEW_EXCLUDED_SPACE_TYPE = "HR_FIN";

export const REVIEW_REASON_MAX = 2000;
/** Số file tối đa đính kèm trong 1 lần gửi duyệt. */
export const REVIEW_FILES_MAX = 10;

export type TaskReviewDecision = "approve" | "changes";

// i18n-ignore — câu gốc server ném (bảng dịch: src/i18n/server-error-sources.ts)
export const TASK_REVIEW_MSG = {
  needResult: "Cần thêm ít nhất 1 kết quả",
  needReviewer: "Chọn Người duyệt trước khi gửi",
  reviewerNotHuman: "Người duyệt phải là người thật, không phải Agent",
  notApplicable: "Việc này không dùng luồng Gửi duyệt — dùng nút Hoàn thành",
  alreadyInReview: "Việc đang chờ duyệt — tải lại trang",
  lockedDone: "Việc đang chờ duyệt — chỉ Người duyệt hoặc quản trị viên được chuyển sang Xong",
  decideDenied: "Chỉ Người duyệt của việc hoặc quản trị viên được duyệt việc này",
  stale: "Task đã thay đổi, tải lại",
  needReason: "Nhập lý do cần sửa",
  reasonTooLong: "Lý do tối đa 2000 ký tự",
  invalidFile: "File đính kèm không hợp lệ — tải lại file rồi gửi lại",
} as const;

/** Space có theo luồng Gửi duyệt không (mọi space trừ HR & FIN). */
export function spaceUsesTaskReview(spaceType: string | null | undefined): boolean {
  return spaceType !== TASK_REVIEW_EXCLUDED_SPACE_TYPE;
}

export interface TaskReviewScope {
  reviewerId: string | null | undefined;
  /** Người làm hiện tại là bot AI. */
  assigneeIsAgent: boolean;
  spaceType: string | null | undefined;
}

/** Việc theo luồng Gửi duyệt (có Người duyệt, task người, không phải HR & FIN). */
export function usesTaskReview(scope: TaskReviewScope): boolean {
  return !!scope.reviewerId && !scope.assigneeIsAgent && spaceUsesTaskReview(scope.spaceType);
}

/** Người xem được bấm Duyệt / Yêu cầu sửa: Người duyệt của việc hoặc Admin hệ thống (bot AI không tính là Admin). */
export function canDecideTaskReview(input: { reviewerId: string | null | undefined; viewerId: string; isAdmin: boolean; viewerIsAgent?: boolean }): boolean {
  if (input.reviewerId && input.reviewerId === input.viewerId) return true;
  return input.isAdmin && !input.viewerIsAgent;
}

/**
 * Khoá máy chủ (spec mục 8): việc theo luồng Gửi duyệt đang Chờ duyệt → Xong chỉ Người duyệt / Admin. Người làm / người duyệt xét theo
 * giá trị ĐANG CÓ (trước bản sửa) — không tự đặt mình làm Người duyệt rồi chuyển Xong trong cùng 1 lần lưu. null = cho qua.
 */
export function taskReviewLockError(input: TaskReviewScope & {
  fromStatus: string | null | undefined;
  toStatus: string;
  actorId: string;
  actorIsAdmin: boolean;
  actorIsAgent?: boolean;
}): string | null {
  if (input.fromStatus !== "IN_REVIEW" || input.toStatus !== "DONE") return null;
  if (!usesTaskReview(input)) return null;
  return canDecideTaskReview({ reviewerId: input.reviewerId, viewerId: input.actorId, isAdmin: input.actorIsAdmin, viewerIsAgent: input.actorIsAgent })
    ? null
    : TASK_REVIEW_MSG.lockedDone;
}

/** Trạng thái đích của quyết định: Duyệt → Xong, Yêu cầu sửa → Đang làm. */
export function decisionStatus(decision: TaskReviewDecision): "DONE" | "IN_PROGRESS" {
  return decision === "approve" ? "DONE" : "IN_PROGRESS";
}

/** Bỏ mục "Chờ duyệt" khỏi dropdown trạng thái của việc theo luồng Gửi duyệt (giữ khi việc đang ở đó để ô hiện đúng nhãn). */
export function reviewStatusOptions<T extends { value: string }>(options: readonly T[], input: { reviewFlow: boolean; status: string }): T[] {
  if (!input.reviewFlow || input.status === "IN_REVIEW") return [...options];
  return options.filter((option) => option.value !== "IN_REVIEW");
}

// ---------- Hộp Gửi duyệt ----------

export interface ReviewResultFile {
  fileName: string;
  fileUrl: string;
}

export interface ReviewResultInput {
  link?: string | null;
  note?: string | null;
  files?: readonly ReviewResultFile[] | null;
}

export interface ReviewResultErrors {
  /** Chưa có kết quả nào. */
  form?: string;
  link?: string;
  note?: string;
}

/** Kiểm kết quả gửi kèm (client hiện ngay, server kiểm lại). Rỗng = hợp lệ. */
export function reviewResultErrors(input: ReviewResultInput): ReviewResultErrors {
  const link = (input.link ?? "").trim();
  const note = (input.note ?? "").trim();
  const errors: ReviewResultErrors = {};
  if (!link && !note && (input.files?.length ?? 0) === 0) errors.form = TASK_REVIEW_MSG.needResult;
  if (note.length > EVIDENCE_NOTE_MAX) errors.note = `Ghi chú tối đa ${EVIDENCE_NOTE_MAX} ký tự`;
  if (link) {
    if (link.length > EVIDENCE_LINK_MAX) errors.link = `Link tối đa ${EVIDENCE_LINK_MAX} ký tự`;
    else if (!normalizeEvidenceLink(link)) errors.link = "Link không hợp lệ — dán link bắt đầu bằng http:// hoặc https://";
  }
  return errors;
}

export const hasReviewResultErrors = (errors: ReviewResultErrors) => Object.keys(errors).length > 0;

/** Nhãn mở đầu bình luận kết quả (spec mục 6: bình luận "Kết quả"). */
export const REVIEW_RESULT_LABEL = "Kết quả";
/** Nhãn mở đầu bình luận lý do của Người duyệt. */
export const CHANGE_REQUEST_LABEL = "Yêu cầu sửa:";

/** HTML bình luận "Kết quả · Gửi duyệt cho <tên>" + ghi chú + link + file. Gọi SAU khi reviewResultErrors rỗng. */
// i18n-ignore — nội dung bình luận lưu DB
export function reviewResultCommentHtml(input: ReviewResultInput & { reviewerName: string }): string {
  const note = (input.note ?? "").trim();
  const link = input.link?.trim() ? normalizeEvidenceLink(input.link) : null;
  const parts = [`<p><strong>${REVIEW_RESULT_LABEL}</strong> · Gửi duyệt cho ${escapeHtml(input.reviewerName)}</p>`];
  for (const paragraph of note.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean)) {
    parts.push(`<p>${paragraph.split("\n").map(escapeHtml).join("<br>")}</p>`);
  }
  if (link) {
    const safe = escapeHtml(link);
    parts.push(`<p>Link: <a href="${safe}" target="_blank" rel="noopener noreferrer nofollow">${safe}</a></p>`);
  }
  for (const file of input.files ?? []) {
    const href = escapeHtml(file.fileUrl);
    parts.push(`<p>File: <a href="${href}" target="_blank" rel="noopener noreferrer nofollow">${escapeHtml(file.fileName)}</a></p>`);
  }
  return parts.join("");
}

// ---------- Yêu cầu sửa ----------

/** Lý do sau khi cắt khoảng trắng, hoặc câu lỗi. */
export function changeRequestReasonError(reason: string | null | undefined): string | null {
  const trimmed = (reason ?? "").trim();
  if (!trimmed) return TASK_REVIEW_MSG.needReason;
  if (trimmed.length > REVIEW_REASON_MAX) return TASK_REVIEW_MSG.reasonTooLong;
  return null;
}

/** Mở đầu nội dung bình luận Yêu cầu sửa (tìm bình luận gần nhất bằng startsWith). */
export const CHANGE_REQUEST_PREFIX = `<p><strong>${CHANGE_REQUEST_LABEL}</strong> `;

/** HTML bình luận "Yêu cầu sửa: <lý do>" (xuống dòng giữ nguyên). */
export function changeRequestCommentHtml(reason: string): string {
  return `${CHANGE_REQUEST_PREFIX}${reason.trim().split("\n").map(escapeHtml).join("<br>")}</p>`;
}

const UNESCAPES: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'" };

/** Đọc lại lý do từ bình luận do changeRequestCommentHtml tạo; bình luận khác → null. */
export function changeRequestReasonOf(content: string): string | null {
  if (!content.startsWith(CHANGE_REQUEST_PREFIX)) return null;
  const body = content.slice(CHANGE_REQUEST_PREFIX.length).replace(/<\/p>$/, "");
  return body.replace(/<br>/g, "\n").replace(/&(amp|lt|gt|quot|#39);/g, (m) => UNESCAPES[m] ?? m);
}

// ---------- Đầu task ----------

export type ReviewHeadNotice =
  /** Đang Chờ duyệt: "Đã gửi cho [tên] lúc [giờ]". */
  | { kind: "pending" }
  /** Vừa bị Yêu cầu sửa: hộp "Cần sửa: [lý do] — [tên], [giờ]". */
  | { kind: "changes" }
  | null;

/**
 * Khối hiện ở đầu task. Chờ duyệt → pending. Đang làm (hoặc Cần làm / Bị chặn) mà lần Yêu cầu sửa gần nhất SAU lần gửi duyệt gần nhất →
 * changes. Còn lại (Xong / Hủy, chưa từng bị trả…) → null.
 */
export function reviewHeadNotice(input: {
  reviewFlow: boolean;
  status: string;
  submittedAt: Date | string | null | undefined;
  changeRequestAt: Date | string | null | undefined;
}): ReviewHeadNotice {
  if (!input.reviewFlow) return null;
  if (input.status === "IN_REVIEW") return { kind: "pending" };
  if (input.status === "DONE" || input.status === "CANCELLED" || !input.changeRequestAt) return null;
  const changes = new Date(input.changeRequestAt).getTime();
  const submitted = input.submittedAt ? new Date(input.submittedAt).getTime() : Number.NEGATIVE_INFINITY;
  return changes >= submitted ? { kind: "changes" } : null;
}

// ---------- Thông báo ----------

// i18n-ignore — nội dung thông báo lưu DB
export const REVIEW_NOTICE = {
  requestTitle: (code: string, title: string) => `Chờ bạn duyệt: ${code} ${title}`.slice(0, 255),
  requestMessage: (actor: string) => `${actor} đã gửi kết quả. Mở việc để bấm “Duyệt” hoặc “Yêu cầu sửa”.`,
  approvedTitle: (code: string, title: string) => `Đã duyệt: ${code} ${title}`.slice(0, 255),
  approvedMessage: (actor: string) => `${actor} đã duyệt — việc chuyển sang Xong.`,
  changesTitle: (code: string, title: string) => `Yêu cầu sửa: ${code} ${title}`.slice(0, 255),
  changesMessage: (actor: string, reason: string) => `${actor} yêu cầu sửa: ${reason}`.slice(0, 5000),
} as const;
