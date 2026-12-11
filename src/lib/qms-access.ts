import "server-only";
import type { Prisma } from "@prisma/client";
import { allowedSpaceWhere, isSystemAdmin, type AuthzSession } from "@/lib/authz";

// Phạm vi ĐỌC của bug / test case QMS (model Bug, TestCase — có cột spaceId tuỳ chọn). Server-only, KHÔNG "use server".
//  - Thuộc space → chỉ thành viên space đó (mọi vai trò) hoặc ADMIN.
//  - Không thuộc space nào (tạo từ trang /bugs, /test-cases — tracker QMS dùng chung) → ai đăng nhập cũng xem, như
//    luật ghi của chúng (bugs.ts / test-cases.ts) và luật bình luận / liên kết (comments.ts, work-item-links.ts).

type QmsScope = { OR: Array<{ spaceId: null } | { space: Prisma.SpaceWhereInput }> };

/**
 * Điều kiện Prisma cho Bug / TestCase xem được: ADMIN → {} (mọi dòng); người khác → dòng không thuộc space nào hoặc
 * thuộc space mình là thành viên (trừ space loại Dự án khi thiếu quyền "Xem Dự án & Công việc" — OGS-146). Dạng `{ AND: [...] }`, nên gộp bằng `{ AND: [readableQmsWhere(session), filter] }`.
 */
export function readableQmsWhere(session: AuthzSession): { AND?: QmsScope[] } {
  if (isSystemAdmin(session)) return {};
  return {
    AND: [{ OR: [{ spaceId: null }, { space: { members: { some: { userId: session.user.id } }, ...allowedSpaceWhere(session) } }] }],
  };
}
