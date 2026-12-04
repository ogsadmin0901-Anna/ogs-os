import { db } from "@/lib/db";
import { getSpaceAccess, isId, type AuthzSession } from "@/lib/authz";
import { EPIC_TYPE_DEFAULTS } from "@/lib/epic-type";
import { APP_NAME } from "@/lib/app-name";
import { projectShowsFeedbackBoard, resolveFeedbackProjectId, type FeedbackInbox } from "@/lib/feedback-inbox";

// KHÔNG đặt trong file "use server": export ở đó thành server action public.

/**
 * Space SCRUM "Phát triển phần mềm <tên phần mềm>" chứa toàn bộ feedback + backlog phát triển.
 * Gửi feedback lần đầu mà chưa có → tự tạo. Đổi theo bản cài: FEEDBACK_SPACE_KEY / FEEDBACK_SPACE_NAME.
 */
export const FEEDBACK_SPACE_KEY = (process.env.FEEDBACK_SPACE_KEY || "QMSDEV").toUpperCase().slice(0, 10);
export const FEEDBACK_SPACE_NAME = process.env.FEEDBACK_SPACE_NAME || `Phát triển phần mềm ${APP_NAME}`;

export type FeedbackSpace = { id: string; key: string; name: string };

/**
 * Space có tab Discovery = bảng Feedback riêng của space đó (dữ liệu không dùng chung): space phát triển
 * + các key trong DISCOVERY_BOARD_SPACE_KEYS (mặc định Execution, phân tách bằng dấu phẩy). Execution đổi mã EXECUTION → EXC
 * (2026-11-04, mã space tối đa 3 ký tự) — giữ cả mã cũ để code mới chạy được trước / sau khi đổi mã trong DB.
 */
export const FEEDBACK_BOARD_SPACE_KEYS = [
  FEEDBACK_SPACE_KEY,
  ...(process.env.DISCOVERY_BOARD_SPACE_KEYS ?? "EXC,EXECUTION")
    .split(",")
    .map((k) => k.trim().toUpperCase())
    .filter(Boolean),
];

export function isFeedbackBoardSpaceKey(key: string) {
  return FEEDBACK_BOARD_SPACE_KEYS.includes(key.toUpperCase());
}

/** Dự án nhận phản hồi của nút góc màn hình (OGS-8): env FEEDBACK_PROJECT_ID, trống → id mặc định (lib/feedback-inbox). */
export const FEEDBACK_PROJECT_ID = resolveFeedbackProjectId(process.env.FEEDBACK_PROJECT_ID);

/** Nhớ kết quả tra dự án nhận phản hồi trong 1 phút — findFeedbackBoardSpace gọi ở mọi thao tác trên bảng. */
const INBOX_TTL_MS = 60_000;
let inboxCache: { at: number; value: FeedbackInbox | null } | null = null;

/**
 * Dự án nhận phản hồi + space chứa nó (tìm theo ID — đổi tên dự án không ảnh hưởng). null = id sai / dự án đã xoá.
 * `fresh`: bỏ qua bộ nhớ tạm (lúc gửi phản hồi — vừa sửa cấu hình / tạo dự án thì có hiệu lực ngay).
 */
export async function findFeedbackInbox(opts: { fresh?: boolean } = {}): Promise<FeedbackInbox | null> {
  const now = Date.now();
  if (!opts.fresh && inboxCache && now - inboxCache.at < INBOX_TTL_MS) return inboxCache.value;
  const project = isId(FEEDBACK_PROJECT_ID)
    ? await db.spaceProject.findUnique({
        where: { id: FEEDBACK_PROJECT_ID },
        select: { id: true, space: { select: { id: true, key: true, name: true } } },
      })
    : null;
  const value = project ? { projectId: project.id, space: project.space } : null;
  inboxCache = { at: now, value };
  return value;
}

/**
 * Mã các space có bảng Feedback, gồm cả space chứa dự án nhận phản hồi — cho truy vấn SQL theo mã space (API Agent PO chấm bảng
 * Feedback). Chỗ dùng FEEDBACK_BOARD_SPACE_KEYS để LOẠI space Feedback khỏi Discovery việc (lib/agent/discovery) giữ danh sách tĩnh:
 * space của dự án nhận vẫn còn Discovery việc cho các dự án khác.
 */
export async function feedbackBoardSpaceKeys(): Promise<string[]> {
  const inbox = await findFeedbackInbox();
  const key = inbox?.space.key.toUpperCase();
  return key && !FEEDBACK_BOARD_SPACE_KEYS.includes(key) ? [...FEEDBACK_BOARD_SPACE_KEYS, key] : FEEDBACK_BOARD_SPACE_KEYS;
}

/**
 * Space theo id nếu nó có bảng Feedback (space phát triển, DISCOVERY_BOARD_SPACE_KEYS, hoặc space chứa dự án nhận phản hồi — OGS-8),
 * không thì null.
 */
export async function findFeedbackBoardSpace(spaceId: unknown): Promise<FeedbackSpace | null> {
  if (!isId(spaceId)) return null;
  const space = await db.space.findUnique({ where: { id: spaceId }, select: { id: true, key: true, name: true } });
  if (!space) return null;
  if (isFeedbackBoardSpaceKey(space.key)) return space;
  return (await findFeedbackInbox())?.space.id === space.id ? space : null;
}

/**
 * Space của tab Discovery dạng bảng Feedback cho trang dự án: space có bảng Feedback theo mã, hoặc đúng dự án nhận phản hồi (OGS-8 —
 * các dự án khác cùng space giữ tab Discovery cũ). null = tab Discovery cũ.
 */
export async function findProjectFeedbackBoardSpace(spaceId: unknown, projectId: string): Promise<FeedbackSpace | null> {
  if (!isId(spaceId)) return null;
  const space = await db.space.findUnique({ where: { id: spaceId }, select: { id: true, key: true, name: true } });
  if (!space) return null;
  const boardSpace = isFeedbackBoardSpaceKey(space.key);
  const inbox = boardSpace ? null : await findFeedbackInbox();
  return projectShowsFeedbackBoard({ spaceId: space.id, projectId, boardSpace }, inbox) ? space : null;
}

export async function findFeedbackSpace(): Promise<FeedbackSpace | null> {
  return db.space.findUnique({ where: { key: FEEDBACK_SPACE_KEY }, select: { id: true, key: true, name: true } });
}

/**
 * Lấy hoặc tạo space phát triển. KHÔNG thêm người gửi làm thành viên — nhân viên khách hàng không được
 * thấy space dev; admin luôn thấy, team dev do admin thêm vào. Feedback cũ chưa gắn space được gom về đây.
 */
export async function ensureFeedbackSpace(): Promise<FeedbackSpace> {
  let space = await findFeedbackSpace();
  if (!space) {
    try {
      space = await db.space.create({
        data: {
          name: FEEDBACK_SPACE_NAME,
          key: FEEDBACK_SPACE_KEY,
          description: `Feedback người dùng và backlog phát triển ${APP_NAME}`,
          type: "SCRUM",
          workItemTypes: {
            create: [
              { ...EPIC_TYPE_DEFAULTS, sortOrder: 0 },
              { name: "Story", icon: "📖", color: "#22c55e", sortOrder: 1 },
              { name: "Task", icon: "☑", color: "#3b82f6", sortOrder: 2 },
              { name: "Bug", icon: "🐛", color: "#ef4444", sortOrder: 3 },
            ],
          },
        },
        select: { id: true, key: true, name: true },
      });
    } catch (e) {
      // 2 người gửi cùng lúc → key unique đụng nhau: lấy bản vừa được tạo.
      space = await findFeedbackSpace();
      if (!space) throw e;
    }
  }
  await db.idea.updateMany({ where: { feedbackType: { not: null }, spaceId: null }, data: { spaceId: space.id } });
  return space;
}

/**
 * Quyền của người xem trên bảng Feedback (tab Discovery) của 1 space — cờ UI, khớp đúng luật server ở
 * src/actions/feedback.ts (vai trò của space — docs/SPACE-ROLES.md):
 *  - canCreate  "issue.create"   thêm feedback (nút Add của bảng)
 *  - canEdit    "issue.edit"     sửa field, chấm điểm, đổi trạng thái NEW / REVIEWING / DISCOVERY của MỌI feedback
 *  - canEditOwn "issue.edit_own" như trên nhưng chỉ feedback của mình (mình tạo / là người làm); thêm theme
 *  - canDecide  "issue.decide"   Approved (đưa vào Backlog) / Rejected, và gỡ 2 trạng thái đó
 *  - canDelete  "issue.delete"   xoá MỌI feedback, đổi tên / xoá theme
 *  - canDeleteOwn "issue.delete_own" xoá feedback của mình
 *  - canComment "comment.create" viết bình luận / insight
 *  - canModerate "comment.delete" xoá bình luận / insight của người khác (người viết luôn xoá được của mình)
 *  - canConfigure "space.manage" sửa mô tả field
 * Ném như getSpaceAccess khi không xem được space.
 */
export interface FeedbackPermissions {
  canCreate: boolean;
  canEdit: boolean;
  canEditOwn: boolean;
  canDecide: boolean;
  canDelete: boolean;
  canDeleteOwn: boolean;
  canComment: boolean;
  canModerate: boolean;
  canConfigure: boolean;
}

export async function getFeedbackPermissions(session: AuthzSession, spaceId: string): Promise<FeedbackPermissions> {
  const access = await getSpaceAccess(session, spaceId);
  return {
    canCreate: access.canCreate,
    canEdit: access.canEdit,
    canEditOwn: access.canEditOwn,
    canDecide: access.canDecide,
    canDelete: access.canDelete,
    canDeleteOwn: access.canDeleteOwn,
    canComment: access.permissions.includes("comment.create"),
    canModerate: access.permissions.includes("comment.delete"),
    canConfigure: access.canManage,
  };
}
