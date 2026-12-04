// Nơi nhận phản hồi gửi từ nút tròn góc màn hình (OGS-8) — luật THUẦN, có test. Truy vấn DB ở lib/feedback-space.ts (findFeedbackInbox).
//  - Dự án nhận = id trong env FEEDBACK_PROJECT_ID; trống → DEFAULT_FEEDBACK_PROJECT_ID (dự án "Ogs AI OS + Automation…" trên os.ogs.vn).
//    Tìm theo ID (đổi tên dự án không ảnh hưởng); space lấy từ dự án, không ghi trong code.
//  - Space chứa dự án đó tự có bảng Feedback (như có trong DISCOVERY_BOARD_SPACE_KEYS) — chỉ cần cấu hình 1 chỗ.

export const DEFAULT_FEEDBACK_PROJECT_ID = "helpybhotu7fktr5zy6c3hdh";

/** Câu báo khi id dự án sai / dự án đã xoá — không tạo dữ liệu, server ghi log. */
export const FEEDBACK_INBOX_MISSING = "Chưa cấu hình được nơi nhận phản hồi";

/** Phản hồi từ nút góc luôn là User Story (người xem đổi loại được trên bảng). */
export const INBOX_FEEDBACK_TYPE = "US" as const;

/** Giá trị env FEEDBACK_PROJECT_ID → id dự án nhận phản hồi (trống / chỉ khoảng trắng → id mặc định). */
export function resolveFeedbackProjectId(raw: string | undefined | null): string {
  return raw?.trim() || DEFAULT_FEEDBACK_PROJECT_ID;
}

export interface FeedbackInbox {
  projectId: string;
  space: { id: string; key: string; name: string };
}

/**
 * Tab Discovery của dự án `projectId` (space `spaceId`) hiện bảng Feedback: space đã có bảng (`boardSpace`), hoặc đúng là dự án nhận
 * phản hồi. Các dự án khác trong space của dự án nhận giữ tab Discovery cũ.
 */
export function projectShowsFeedbackBoard(
  args: { spaceId: string; projectId: string; boardSpace: boolean },
  inbox: FeedbackInbox | null,
): boolean {
  if (args.boardSpace) return true;
  return !!inbox && inbox.projectId === args.projectId && inbox.space.id === args.spaceId;
}
