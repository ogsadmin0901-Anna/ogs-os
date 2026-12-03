// Câu báo lỗi + mã HTTP của API Ogs OS App (EXC-1436). THUẦN — test: errors.test.ts.

export const MOBILE_ERROR = {
  SESSION_ENDED: "Phiên đăng nhập đã hết hạn hoặc tài khoản đã bị khoá. Vui lòng đăng nhập lại.",
  FORBIDDEN: "Bạn không phải thành viên của cuộc trò chuyện này",
  NOT_FOUND: "Cuộc trò chuyện hoặc tin nhắn không còn tồn tại",
  SPACE_FORBIDDEN: "Bạn không có quyền xem space này",
  NO_BACKLOG: "Space này không có Backlog",
  NOT_AUTHOR_EDIT: "Chỉ người gửi mới sửa được tin nhắn này",
  NOT_AUTHOR_DELETE: "Chỉ người gửi hoặc người quản lý Chat mới xoá được tin nhắn này",
} as const;

// Hai câu dưới đây DUPLICATE từ module server-only (errors.ts phải thuần để test bằng tsx): WORK_ITEM_NOT_FOUND ở
// src/lib/work-item-access.ts, PARENT_NOT_FOUND ở src/actions/comments.ts — đổi nguồn thì đổi theo (errors.test.ts giữ nguyên câu).
const WORK_ITEM_NOT_FOUND = "Mục này không tồn tại hoặc đã bị xoá";
const COMMENT_PARENT_NOT_FOUND = "Đối tượng của bình luận không tồn tại hoặc bạn không có quyền xem";
// Hai câu của Lịch — DUPLICATE từ src/lib/calendar-task-detail.ts (TASK_READ_ONLY, TASK_NOT_FOUND; module đó dùng Prisma).
const CALENDAR_TASK_READ_ONLY = "Bạn chỉ có quyền xem — việc của người khác cần quyền “Sửa việc của người khác” của space";
const CALENDAR_TASK_NOT_FOUND = "Không tìm thấy công việc này (hoặc bạn không có quyền xem)";
// Câu của khách hàng (CUSTOMER_NOT_FOUND ở lib/crm/customer-access.ts; câu từ chối ở lib/crm/customer-permissions.ts và
// lib/space-decision.ts) — cũng DUPLICATE vì module gốc server-only.
const CUSTOMER_NOT_FOUND = "Khách hàng không tồn tại hoặc đã bị xoá";
const DENIED_PREFIXES = [
  "Bạn chỉ sửa được khách hàng", // CUSTOMER_EDIT_OTHERS_DENIED
  "Bạn chưa được cấp quyền", // spaceDeniedMessage mặc định (vd bình luận)
  "Đổi người phụ trách khách hàng cần quyền", // CUSTOMER_REASSIGN_DENIED
  "Bạn không phải thành viên của space này",
];
const NO_PERMISSION_PREFIX = "Bạn không có quyền ";
// Duyệt code / bước người — DUPLICATE từ src/actions/code-review.ts (NOT_APPROVER) và src/actions/human-step.ts (assertActor:
// "Chỉ <tên> (hoặc admin) bấm được"); 2 file đó "use server" + Prisma.
const NOT_CODE_APPROVER = "Chỉ người phụ trách / PIC dự án (hoặc người tạo việc / admin) duyệt code";
const HUMAN_STEP_NOT_ACTOR = /^Chỉ .+ \(hoặc admin\) bấm được$/;
/**
 * Việc đã sang bước khác (người khác vừa bấm / bot vừa đổi) — NOT_WAITING / NOT_DONE của 2 file trên (+ bước bị xoá khỏi quy trình).
 * Câu Web kết thúc bằng " — tải lại trang"; app tự tải lại nên bỏ hậu tố.
 */
const STALE_SUFFIX = " — tải lại trang";
const REVIEW_STALE = new Set([
  "Việc không còn chờ duyệt code",
  "Việc không còn ở bước Xong",
  "Việc không còn ở bước này",
  "Bước này không còn trong quy trình",
]);

/**
 * ActionError của server action chat → mã HTTP + câu tiếng Việt cho app. Một số câu của actions/chat là tiếng Anh ngắn
 * ("Forbidden", "Channel not found"…) — đổi sang câu dễ hiểu; còn lại giữ nguyên (đã là tiếng Việt).
 */
export function mobileErrorStatus(message: string): { status: number; text: string } {
  switch (message) {
    case "Unauthorized":
    case "Account is locked":
      return { status: 401, text: MOBILE_ERROR.SESSION_ENDED };
    case "Forbidden":
      return { status: 403, text: MOBILE_ERROR.FORBIDDEN };
    // Sửa / xoá tin của người khác (EXC-1465) — câu của actions/chat editMessage / deleteMessage.
    case "Only the author can edit this message":
      return { status: 403, text: MOBILE_ERROR.NOT_AUTHOR_EDIT };
    case MOBILE_ERROR.NOT_AUTHOR_DELETE:
      return { status: 403, text: MOBILE_ERROR.NOT_AUTHOR_DELETE };
    case "Channel not found":
    case "Message not found":
      return { status: 404, text: MOBILE_ERROR.NOT_FOUND };
    case CALENDAR_TASK_READ_ONLY:
    case NOT_CODE_APPROVER:
      return { status: 403, text: message };
    case CALENDAR_TASK_NOT_FOUND:
    case WORK_ITEM_NOT_FOUND:
    case CUSTOMER_NOT_FOUND:
    case COMMENT_PARENT_NOT_FOUND:
      return { status: 404, text: message };
    default:
      // Mọi câu "Bạn không có quyền …" của server action (work item, bình luận…) → 403 giữ nguyên câu.
      if (message.startsWith(NO_PERMISSION_PREFIX)) return { status: 403, text: message };
      if (DENIED_PREFIXES.some((p) => message.startsWith(p))) return { status: 403, text: message };
      if (HUMAN_STEP_NOT_ACTOR.test(message)) return { status: 403, text: message };
      if (message.endsWith(STALE_SUFFIX) && REVIEW_STALE.has(message.slice(0, -STALE_SUFFIX.length))) {
        return { status: 409, text: message.slice(0, -STALE_SUFFIX.length) };
      }
      return { status: 400, text: message };
  }
}
