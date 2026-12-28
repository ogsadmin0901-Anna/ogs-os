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

// ---------- Luồng trả lời góp ý (OGS-326) ----------
// Mỗi góp ý có 1 luồng riêng giữa người gửi và CEO/Admin: trả lời (REPLY — chữ + ảnh) và dòng hệ thống (SYSTEM) ghi khi góp ý
//  - sang Không làm (bắt buộc lý do) → "Góp ý <tiêu đề> không làm: <lý do>", báo người gửi;
//  - sang Đã duyệt (đã tạo việc) → "Đã nhận, đang làm — <mã việc>", báo người gửi;
//  - việc liên kết sang Hoàn thành (góp ý thành Đã xong) → "Đã xong — <mã việc>", báo người gửi đúng 1 lần;
//  - việc liên kết mở lại sau Hoàn thành → "Việc mở lại, góp ý quay về Đang xử lý", KHÔNG báo.
// Đang xem xét / Đang tìm hiểu: không ghi, không báo. Người gửi trả lời → báo mọi CEO/Admin; CEO/Admin trả lời → báo người gửi.

export const FEEDBACK_THREAD_EVENTS = ["rejected", "approved", "done", "reopened"] as const;
export type FeedbackThreadEvent = (typeof FEEDBACK_THREAD_EVENTS)[number];

export function isFeedbackThreadEvent(value: unknown): value is FeedbackThreadEvent {
  return typeof value === "string" && (FEEDBACK_THREAD_EVENTS as readonly string[]).includes(value);
}

/** Loại thông báo: có trả lời mới trong luồng / góp ý đổi trạng thái (cả hai có đẩy lên điện thoại — lib/push/web-push-model.ts). */
export const FEEDBACK_REPLY_TYPE = "feedback_reply";
export const FEEDBACK_STATUS_TYPE = "feedback_status";

export const FEEDBACK_REJECT_REASON_MAX = 1000;
export const FEEDBACK_REJECT_REASON_REQUIRED = "Nhập lý do Không làm — người gửi góp ý sẽ nhận lý do này";
export const FEEDBACK_REJECT_REASON_TOO_LONG = `Lý do Không làm tối đa ${FEEDBACK_REJECT_REASON_MAX} ký tự`;

/** Lý do Không làm gửi lên → chuỗi lưu (gọn khoảng trắng hai đầu). Trống / không phải chữ → Error(REQUIRED); quá dài → Error(TOO_LONG). */
export function feedbackRejectReason(raw: unknown): string {
  const text = typeof raw === "string" ? raw.trim() : "";
  if (!text) throw new Error(FEEDBACK_REJECT_REASON_REQUIRED);
  if (text.length > FEEDBACK_REJECT_REASON_MAX) throw new Error(FEEDBACK_REJECT_REASON_TOO_LONG);
  return text;
}

/** Lần đổi trạng thái này có phải "chuyển sang Không làm" không (đang Không làm rồi thì không đòi lý do lại). */
export function needsRejectReason(currentStatus: string, nextStatus: string | undefined): boolean {
  return nextStatus === "REJECTED" && currentStatus !== "REJECTED";
}

export const FEEDBACK_REPLY_MAX = 20_000;
export const FEEDBACK_REPLY_EMPTY = "Nhập nội dung hoặc đính ảnh trước khi gửi";
export const FEEDBACK_REPLY_TOO_LONG = "Trả lời quá dài, vui lòng rút gọn";
export const FEEDBACK_THREAD_IMAGES_MAX = 20;

/** Ảnh trong HTML trả lời (src của <img>, không trùng, tối đa FEEDBACK_THREAD_IMAGES_MAX) — cột images của dòng trả lời. */
export function feedbackThreadImages(html: string): string[] {
  const out: string[] = [];
  for (const m of html.matchAll(/<img\b[^>]*?\ssrc\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) {
    const src = (m[1] ?? m[2] ?? "").trim();
    if (src && !out.includes(src)) out.push(src);
    if (out.length >= FEEDBACK_THREAD_IMAGES_MAX) break;
  }
  return out;
}

/** Dòng hệ thống cần ghi khi việc liên kết đổi trạng thái: thành Đã xong mà dòng trạng thái gần nhất chưa phải "done" → done; quay về Đang
 * xử lý sau "done" → reopened; còn lại (đã ghi rồi, gọi lặp, góp ý cũ chưa có dòng nào mà chưa xong) → null. Chống báo trùng khi cùng 1
 * lần Hoàn thành được gọi nhiều lần. */
export function feedbackThreadSyncEvent(box: FeedbackBoxStatus, lastEvent: string | null | undefined): "done" | "reopened" | null {
  if (box === "done") return lastEvent === "done" ? null : "done";
  if (box === "in_progress" && lastEvent === "done") return "reopened";
  return null;
}

/** Người nhận thông báo khi có trả lời: người gửi góp ý trả lời → mọi CEO/Admin; người khác (CEO/Admin) trả lời → người gửi. Không báo
 * chính người viết, không trùng. */
export function feedbackReplyRecipients(args: { authorId: string; senderId: string; adminIds: readonly string[] }): string[] {
  const ids = args.authorId === args.senderId ? args.adminIds : [args.senderId];
  return [...new Set(ids)].filter((id) => id && id !== args.authorId);
}

/** Thông báo trả lời: "<Tên> trả lời góp ý: <tiêu đề>", câu phụ = đoạn đầu trả lời (chỉ có ảnh → "Đã gửi ảnh"). */
export function feedbackReplyNotifyContent(args: { authorName: string | null | undefined; title: string; bodyText: string; hasImages: boolean }): { title: string; message: string } {
  const name = args.authorName?.trim() || "Người dùng";
  const text = clipText(args.bodyText, NOTIFY_MESSAGE_MAX);
  return {
    title: clipText(`${name} trả lời góp ý: ${args.title}`, NOTIFY_TITLE_MAX),
    message: text || (args.hasImages ? "Đã gửi ảnh" : ""),
  };
}

/** Thông báo đổi trạng thái cho người gửi (spec mục 5). Mở lại không báo → không có mẫu. */
export function feedbackStatusNotifyContent(
  args: { event: Exclude<FeedbackThreadEvent, "reopened">; title: string; reason?: string | null; taskCode?: string | null },
): { title: string; message: string } {
  const code = args.taskCode?.trim() || "";
  switch (args.event) {
    case "rejected":
      return {
        title: clipText(`Góp ý “${args.title}” không làm: ${args.reason ?? ""}`, NOTIFY_TITLE_MAX),
        message: clipText(args.reason ?? "", NOTIFY_MESSAGE_MAX),
      };
    case "approved":
      return { title: clipText(`Góp ý “${args.title}”: Đã nhận, đang làm${code ? ` — ${code}` : ""}`, NOTIFY_TITLE_MAX), message: "" };
    case "done":
      return { title: clipText(`Góp ý “${args.title}”: Đã xong${code ? ` — ${code}` : ""}`, NOTIFY_TITLE_MAX), message: "" };
  }
}
