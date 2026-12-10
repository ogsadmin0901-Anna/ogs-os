// Video Booking (OGS-82 spec 04.7, mục 5–9). THUẦN — dùng chung server action + giao diện; test cạnh file.
// Mỗi video có các phiên bản v1, v2…: bản đã duyệt bị khoá (không sửa / xoá), mỗi lúc chỉ 1 bản chờ duyệt,
// số vòng duyệt = số phiên bản đã gửi, vượt quota sửa chỉ gắn cờ (không chặn).

import { z } from "zod";
import { isYmd, vnToday, type Ymd } from "@/lib/calendar-time";
import { idField, intMin, optIdField, optYmd, parseWith, reqText, reqUrl, text, type ParseResult } from "@/lib/commerce/booking-form";

export const VIDEO_STATUSES = ["BRIEF", "IN_PRODUCTION", "PENDING_REVIEW", "CHANGES_REQUESTED", "APPROVED", "DELIVERED"] as const;
export type VideoStatus = (typeof VIDEO_STATUSES)[number];

export const VIDEO_REVIEW_STATUSES = ["PENDING", "APPROVED", "CHANGES_REQUESTED"] as const;
export type VideoReviewStatus = (typeof VIDEO_REVIEW_STATUSES)[number];

export function isVideoStatus(v: unknown): v is VideoStatus {
  return typeof v === "string" && (VIDEO_STATUSES as readonly string[]).includes(v);
}

/** Khoá lỗi (khoá chữ song ngữ "err.*" của commerce). */
export type VideoRuleError =
  | "err.video.delivered"
  | "err.video.noReviewer"
  | "err.video.pendingExists"
  | "err.video.notReviewer"
  | "err.video.notPending"
  | "err.video.versionLocked"
  | "err.video.notApproved"
  | "err.video.notBrief";

export type VideoRuleResult = { ok: true } | { ok: false; error: VideoRuleError };

const OK: VideoRuleResult = { ok: true };
const fail = (error: VideoRuleError): VideoRuleResult => ({ ok: false, error });

export type VersionFacts = { id: string; versionNo: number; reviewStatus: VideoReviewStatus };
export type VideoFacts = { status: VideoStatus; reviewerUserId: string | null; versions: readonly VersionFacts[] };

/** "Bắt đầu sản xuất": chỉ từ Brief. */
export function canStartProduction(video: Pick<VideoFacts, "status">): VideoRuleResult {
  return video.status === "BRIEF" ? OK : fail("err.video.notBrief");
}

/** Gửi bản mới: mọi trạng thái trừ Đã bàn giao; phải có người duyệt; đang có bản chờ duyệt thì chặn. */
export function canSubmitVersion(video: VideoFacts): VideoRuleResult {
  if (video.status === "DELIVERED") return fail("err.video.delivered");
  if (!video.reviewerUserId) return fail("err.video.noReviewer");
  if (video.versions.some((v) => v.reviewStatus === "PENDING")) return fail("err.video.pendingExists");
  return OK;
}

/** Số phiên bản kế tiếp = số lớn nhất + 1 (server cấp; unique videoId + versionNo chặn gửi trùng). */
export function nextVersionNo(versions: readonly Pick<VersionFacts, "versionNo">[]): number {
  return versions.reduce((max, v) => Math.max(max, v.versionNo), 0) + 1;
}

export type ReviewDecision = "APPROVED" | "CHANGES_REQUESTED";

/** Duyệt / yêu cầu sửa: chỉ người duyệt của video, chỉ bản đang chờ duyệt. */
export function canReviewVersion(video: VideoFacts, versionId: string, userId: string): VideoRuleResult {
  if (!video.reviewerUserId || video.reviewerUserId !== userId) return fail("err.video.notReviewer");
  const version = video.versions.find((v) => v.id === versionId);
  if (!version) return fail("err.video.notPending");
  if (version.reviewStatus === "APPROVED") return fail("err.video.versionLocked");
  if (version.reviewStatus !== "PENDING") return fail("err.video.notPending");
  return OK;
}

/** Trạng thái video sau khi người duyệt quyết định. */
export function videoStatusAfterReview(decision: ReviewDecision): VideoStatus {
  return decision === "APPROVED" ? "APPROVED" : "CHANGES_REQUESTED";
}

/** Sửa / xoá 1 phiên bản: bản đã duyệt bị khoá. */
export function canEditVersion(version: Pick<VersionFacts, "reviewStatus">): VideoRuleResult {
  return version.reviewStatus === "APPROVED" ? fail("err.video.versionLocked") : OK;
}

/** Đánh dấu đã bàn giao: chỉ khi video Đã duyệt. */
export function canMarkDelivered(video: Pick<VideoFacts, "status">): VideoRuleResult {
  return video.status === "APPROVED" ? OK : fail("err.video.notApproved");
}

/** Số vòng duyệt = số phiên bản đã gửi. */
export function reviewRounds(versions: readonly unknown[]): number {
  return versions.length;
}

/** Cờ "Vượt quota sửa": (số vòng − 1) > quota sửa. */
export function overRevisionQuota(rounds: number, revisionQuota: number): boolean {
  return rounds - 1 > revisionQuota;
}

export type VideoListFacts = { status: VideoStatus; dueDate: Ymd | null };

export type VideoSummary = {
  byStatus: Record<VideoStatus, number>;
  total: number;
  /** Ngày bàn giao nhỏ nhất ≥ hôm nay (giờ VN) của video chưa bàn giao; null = hiện "—". */
  nextDueDate: Ymd | null;
};

/** Số đếm trên hàng thẻ số — tính theo danh sách ĐÃ lọc. Mỗi dòng = 1 video (sản lượng không nhân vào số đếm). */
export function summarizeVideos(videos: readonly VideoListFacts[], now: Date = new Date()): VideoSummary {
  const today = vnToday(now);
  const byStatus = Object.fromEntries(VIDEO_STATUSES.map((s) => [s, 0])) as Record<VideoStatus, number>;
  let nextDueDate: Ymd | null = null;
  for (const v of videos) {
    byStatus[v.status] += 1;
    if (v.status === "DELIVERED" || !v.dueDate || !isYmd(v.dueDate) || v.dueDate < today) continue;
    if (nextDueDate === null || v.dueDate < nextDueDate) nextDueDate = v.dueDate;
  }
  return { byStatus, total: videos.length, nextDueDate };
}

/**
 * Xoá 1 bản chưa duyệt: video đang "Chờ duyệt" mà không còn bản chờ → lấy theo bản gần nhất còn lại (Đã duyệt / Cần sửa), không còn
 * bản nào → "Đang sản xuất". Trạng thái khác giữ nguyên.
 */
export function videoStatusAfterVersionRemoved(status: VideoStatus, remaining: readonly Pick<VersionFacts, "versionNo" | "reviewStatus">[]): VideoStatus {
  if (status !== "PENDING_REVIEW" || remaining.some((v) => v.reviewStatus === "PENDING")) return status;
  const latest = [...remaining].sort((a, b) => b.versionNo - a.versionNo)[0];
  if (!latest) return "IN_PRODUCTION";
  return latest.reviewStatus === "APPROVED" ? "APPROVED" : "CHANGES_REQUESTED";
}

// ---------- Form → dữ liệu lưu ----------

export const videoInputSchema = z.strictObject({
  customerId: idField,
  projectId: idField,
  picUserId: optIdField,
  title: reqText(200),
  brief: text(),
  format: text(200),
  channel: text(200),
  outputQty: intMin(1),
  revisionQuota: intMin(0),
  shotList: text(),
  dueDate: optYmd,
  reviewerUserId: optIdField,
  usageRights: text(),
});

export type VideoInput = z.infer<typeof videoInputSchema>;

export function parseVideoInput(input: unknown): ParseResult<VideoInput> {
  return parseWith(videoInputSchema, input);
}

export function emptyVideoInput(): VideoInput {
  return {
    customerId: "",
    projectId: "",
    picUserId: "",
    title: "",
    brief: "",
    format: "",
    channel: "",
    outputQty: 1,
    revisionQuota: 2,
    shotList: "",
    dueDate: "",
    reviewerUserId: "",
    usageRights: "",
  };
}

export const versionInputSchema = z.strictObject({ fileUrl: reqUrl, note: text() });
export type VersionInput = z.infer<typeof versionInputSchema>;

/** Gửi / sửa 1 bản: link file bắt buộc, đúng dạng http(s). */
export function parseVersionInput(input: unknown): ParseResult<VersionInput> {
  return parseWith(versionInputSchema, input);
}

export const reviewInputSchema = z.strictObject({
  decision: z.enum(["APPROVED", "CHANGES_REQUESTED"], { error: "err.choice" }),
  note: text(),
});
export type ReviewInput = z.infer<typeof reviewInputSchema>;

export function parseReviewInput(input: unknown): ParseResult<ReviewInput> {
  return parseWith(reviewInputSchema, input);
}
