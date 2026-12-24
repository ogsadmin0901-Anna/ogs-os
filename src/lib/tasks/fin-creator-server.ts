import "server-only";
import { db } from "@/lib/db";
import { isId } from "@/lib/ids";
import { isAiCaller } from "@/lib/hr-fin/hr-fin-access";
import { isSystemAdmin, type AuthzSession } from "@/lib/permissions";
import { isFinCreatorScope, isOwnFinCreatorItem } from "@/lib/tasks/fin-creator-model";
import { isFinanceSpace } from "@/lib/tasks/task-area-model";

// OGS-235 — phần đọc DB của ngoại lệ "vai Tài chính tự tạo việc Finance ở space HR & FIN" (luật: fin-creator-model.ts). Server-only.

/** Người gọi có nhóm Tài chính (không CEO / Admin), là người bấm trên Web / app (không phải agent / MCP). */
export function isFinCreatorViewer(session: AuthzSession): boolean {
  return !isSystemAdmin(session) && isFinCreatorScope(session.user.workScope) && !isAiCaller();
}

/**
 * Space `spaceId` là space nhận việc Finance (loại HR & FIN, hoặc space Finance mã FIN dù loại gì) mà người gọi (nhóm Tài chính) KHÔNG là thành viên — chỉ khi đó mới cần ngoại lệ. Thành viên / Admin /
 * space khác → false (dùng luật thường). 1 truy vấn.
 */
export async function isFinCreatorSpace(session: AuthzSession, spaceId: unknown): Promise<boolean> {
  if (!isFinCreatorViewer(session) || !isId(spaceId)) return false;
  const space = await db.space.findUnique({
    where: { id: spaceId },
    select: { type: true, key: true, members: { where: { userId: session.user.id }, select: { userId: true } } },
  });
  return !!space && isFinanceSpace(space) && space.members.length === 0;
}

/** Việc `itemId` là việc Finance người gọi tạo ở space HR & FIN `spaceId` (mình không là thành viên space). */
export async function isFinCreatorItemInSpace(session: AuthzSession, spaceId: string, itemId: string): Promise<boolean> {
  if (!isId(itemId) || !(await isFinCreatorSpace(session, spaceId))) return false;
  const item = await db.workItem.findFirst({ where: { id: itemId, spaceId }, select: { reporterId: true, area: true } });
  // isFinCreatorSpace đã xác nhận space nhận việc Finance — chỉ còn xét người tạo + Không gian.
  return !!item && isOwnFinCreatorItem({ viewerId: session.user.id, finCreator: true, spaceType: "HR_FIN", reporterId: item.reporterId, area: item.area });
}

/**
 * Người chọn được làm Người làm khi người tạo (không là thành viên) mở việc của mình: thành viên còn hoạt động của space + chính mình (đầu
 * danh sách). Chỉ tên / ảnh — không lộ việc nào.
 */
export async function finCreatorPeople(session: AuthzSession, spaceId: string): Promise<{ id: string; name: string; avatarUrl: string | null }[]> {
  const [rows, me] = await Promise.all([
    db.spaceMember.findMany({
      where: { spaceId, user: { locked: false } },
      select: { user: { select: { id: true, name: true, avatarUrl: true } } },
      orderBy: { user: { name: "asc" } },
    }),
    db.user.findUnique({ where: { id: session.user.id }, select: { id: true, name: true, avatarUrl: true } }),
  ]);
  const people = rows.map((r) => r.user);
  return me && !people.some((p) => p.id === me.id) ? [me, ...people] : people;
}
