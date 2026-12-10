import type { CreatorStatus, CreatorSummary } from "@/lib/commerce/creator-booking-model";
import type { VideoReviewStatus, VideoStatus, VideoSummary } from "@/lib/commerce/video-booking-model";
import type { FieldErrors } from "@/lib/commerce/booking-form";
import type { OpsCustomerRef, OpsFilterOptions, OpsProjectRef } from "@/lib/commerce/commerce-ops-types";

// Dữ liệu màn hình tab KOL / UGC và Video Booking (OGS-82) — server (src/actions/commerce-creator.ts, commerce-video.ts) ↔ client.
// THUẦN (chỉ kiểu).

export type { BookingFilterValue as BookingFilter } from "@/lib/commerce/booking-form";

type PersonRef = { id: string; name: string } | null;

export interface CreatorCardRow {
  id: string;
  customer: OpsCustomerRef | null;
  project: OpsProjectRef;
  pic: PersonRef;
  creatorName: string;
  contact: string;
  product: string;
  deliverables: string;
  sampleQty: number;
  sampleSentAt: string | null;
  sampleReceivedAt: string | null;
  approvedAt: string | null;
  /** null khi trống HOẶC khi người xem không có quyền (xem feeVisible) — server đã bỏ số. */
  feeVnd: number | null;
  commissionPct: number | null;
  /** false = người xem không được thấy phí thẻ này (hiện "—"). */
  feeVisible: boolean;
  usageRights: string;
  postUrl: string;
  status: CreatorStatus;
  sortOrder: number;
  archived: boolean;
  missingPostUrl: boolean;
  updatedAt: string;
}

export interface CreatorListResult {
  cards: CreatorCardRow[];
  summary: CreatorSummary;
  options: OpsFilterOptions;
  /** Số thẻ khi bỏ lọc khách / dự án / PIC / trạng thái (phân biệt "Chưa có thẻ" với "Không có kết quả"). */
  totalUnfiltered: number;
}

export interface CreatorLogRow {
  id: string;
  fromStatus: CreatorStatus;
  toStatus: CreatorStatus;
  userName: string | null;
  createdAt: string;
}

/** Form thẻ: người sửa được thấy / nhập phí khi có finance.view hoặc phụ trách dự án đang chọn. */
export interface CreatorFeeScope {
  financeView: boolean;
  ownedProjectIds: string[];
}

export interface VideoVersionRow {
  id: string;
  versionNo: number;
  fileUrl: string;
  note: string;
  submittedBy: string | null;
  submittedAt: string;
  reviewStatus: VideoReviewStatus;
  reviewedBy: string | null;
  reviewedAt: string | null;
  reviewNote: string;
}

export interface VideoRow {
  id: string;
  customer: OpsCustomerRef | null;
  project: OpsProjectRef;
  pic: PersonRef;
  title: string;
  brief: string;
  format: string;
  channel: string;
  outputQty: number;
  revisionQuota: number;
  shotList: string;
  dueDate: string | null;
  reviewer: PersonRef;
  usageRights: string;
  status: VideoStatus;
  archived: boolean;
  /** Số vòng duyệt = số phiên bản đã gửi. */
  rounds: number;
  overQuota: boolean;
  /** Mới nhất trước. */
  versions: VideoVersionRow[];
  updatedAt: string;
}

export interface VideoListResult {
  rows: VideoRow[];
  summary: VideoSummary;
  options: OpsFilterOptions;
  totalUnfiltered: number;
}

export type BookingSaveResult = { ok: true; id: string } | { ok: false; fieldErrors: FieldErrors };
