// Hộp góp ý + Góp ý của tôi (OGS-265) — luật THUẦN, dùng chung server / client / test (feedback-box-model.test.ts).
//  - 4 trạng thái hộp CHỈ là cách hiển thị, quy đổi từ trạng thái Discovery (không đổi dữ liệu, không đụng bảng Discovery — spec mục 5):
//      Mới = NEW · Đang xử lý = REVIEWING / DISCOVERY / APPROVED mà việc tạo từ góp ý chưa Hoàn thành · Đã xong = APPROVED và việc tạo từ
//      góp ý đã Hoàn thành · Không làm = REJECTED.
//  - "Đã xem" tính chung cho mọi CEO/Admin: cột idea.seenAt (null = chưa xem).
//  - Thông báo cho CEO/Admin: "<Tên> gửi góp ý: <tiêu đề>", bấm mở /feedback?tab=inbox&selected=<id>; người gửi là CEO/Admin thì không tự báo.

export const FEEDBACK_BOX_STATUSES = ["new", "in_progress", "done", "rejected"] as const;
export type FeedbackBoxStatus = (typeof FEEDBACK_BOX_STATUSES)[number];

export function isFeedbackBoxStatus(value: unknown): value is FeedbackBoxStatus {
  return typeof value === "string" && (FEEDBACK_BOX_STATUSES as readonly string[]).includes(value);
}

/** Việc tạo từ góp ý (WorkItem.status). */
export interface FeedbackBoxWorkItem {
  status: string;
}

/**
 * Trạng thái hộp của 1 góp ý. Đã duyệt: "Đã xong" khi có việc tạo từ góp ý và mọi việc (bỏ việc đã huỷ) đều DONE; còn lại (chưa có việc,
 * việc đang làm, mọi việc đều huỷ) → "Đang xử lý". Trạng thái lạ → "Mới".
 */
export function feedbackBoxStatus(fb: { status: string; workItems: readonly FeedbackBoxWorkItem[] }): FeedbackBoxStatus {
  switch (fb.status) {
    case "REJECTED":
      return "rejected";
    case "REVIEWING":
    case "DISCOVERY":
      return "in_progress";
    case "APPROVED": {
      const live = fb.workItems.filter((w) => w.status !== "CANCELLED");
      return live.length > 0 && live.every((w) => w.status === "DONE") ? "done" : "in_progress";
    }
    default:
      return "new";
  }
}

/** Câu lỗi khi tham số lọc trạng thái hộp sai (API agent). */
export const FEEDBACK_BOX_STATUS_INVALID = `Trạng thái hộp không hợp lệ — chọn ${FEEDBACK_BOX_STATUSES.join(", ")} (nhiều giá trị cách nhau bằng dấu phẩy)`;

/** Tham số `box=` (vd "new,in_progress") → danh sách trạng thái; trống → null (không lọc). Giá trị lạ → Error(FEEDBACK_BOX_STATUS_INVALID). */
export function parseFeedbackBoxFilter(raw: string | null | undefined): FeedbackBoxStatus[] | null {
  const parts = (raw ?? "")
    .split(",")
    .map((p) => p.trim().toLowerCase())
    .filter(Boolean);
  if (parts.length === 0) return null;
  if (!parts.every(isFeedbackBoxStatus)) throw new Error(FEEDBACK_BOX_STATUS_INVALID);
  return [...new Set(parts as FeedbackBoxStatus[])];
}

/** Số góp ý theo từng trạng thái hộp + số chưa xem. */
export function feedbackBoxCounts(items: readonly { box: FeedbackBoxStatus; seenAt: string | Date | null }[]): Record<FeedbackBoxStatus | "all" | "unseen", number> {
  const counts = { all: items.length, unseen: 0, new: 0, in_progress: 0, done: 0, rejected: 0 };
  for (const it of items) {
    counts[it.box] += 1;
    if (!it.seenAt) counts.unseen += 1;
  }
  return counts;
}

// ---------- Người nhận / thông báo ----------

/** CEO/Admin (spec mục 8): có vai CEO của khung V6.3 (kể cả vai gộp có CEO) hoặc quyền ADMIN hệ thống. */
export function isFeedbackAdminRole(who: { systemRole: string | null | undefined; ceo: boolean }): boolean {
  return who.systemRole === "ADMIN" || who.ceo;
}

/** Người nhận thông báo góp ý mới: mọi CEO/Admin trừ chính người gửi (không trùng). */
export function feedbackNotifyRecipients(adminIds: readonly string[], senderId: string): string[] {
  return [...new Set(adminIds)].filter((id) => id && id !== senderId);
}

export const FEEDBACK_SUBMITTED_TYPE = "feedback_submitted";
const NOTIFY_TITLE_MAX = 255;
const NOTIFY_MESSAGE_MAX = 300;

/** Link mở góp ý ngay trong Hộp góp ý (CEO không phải thành viên space vẫn mở được — spec mục 9). */
export function feedbackInboxHref(id: string): string {
  return `/feedback?tab=inbox&selected=${encodeURIComponent(id)}`;
}

export function feedbackMineHref(id: string): string {
  return `/feedback?tab=mine&selected=${encodeURIComponent(id)}`;
}

function clipText(text: string, max: number): string {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}

/** Nội dung thông báo: tiêu đề "<Tên> gửi góp ý: <tiêu đề>" (≤ 255 ký tự), câu phụ = đoạn đầu mô tả (chữ thuần). */
export function feedbackNotifyContent(args: { senderName: string | null | undefined; title: string; descriptionText?: string | null }): { title: string; message: string } {
  const name = args.senderName?.trim() || "Người dùng";
  return {
    title: clipText(`${name} gửi góp ý: ${args.title}`, NOTIFY_TITLE_MAX),
    message: clipText(args.descriptionText ?? "", NOTIFY_MESSAGE_MAX),
  };
}

// ---------- Phạm vi hộp ----------

/** Space giữ góp ý cũ (spec mục 7): space phát triển theo env FEEDBACK_SPACE_KEY + QMSDEV (space mặc định cũ), không trùng. */
export function legacyFeedbackSpaceKeys(feedbackSpaceKey: string): string[] {
  return [...new Set([feedbackSpaceKey.toUpperCase(), "QMSDEV"])];
}
