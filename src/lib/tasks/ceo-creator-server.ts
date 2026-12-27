import "server-only";
import { db } from "@/lib/db";
import { isId } from "@/lib/ids";
import { isSpaceTypeBlockedFor } from "@/lib/authz";
import { isAiCaller } from "@/lib/hr-fin/hr-fin-access";
import { isSystemAdmin, type AuthzSession } from "@/lib/permissions";
import { CEO_OPEN_AREAS, ceoOpensArea, isAreaHomeSpace, type AreaActor, type WorkAreaValue } from "@/lib/tasks/task-area-model";

// OGS-330 — vai CEO (V6.3) tạo việc ở space riêng của Khách hàng / Tài chính / Nhân sự (CRM / FIN / PEP) mà không cần là thành viên, như
// Admin hệ thống (luật thuần: ceoOpensArea — task-area-model.ts). Chỉ người bấm trên Web / app (không agent / MCP), không phải Admin hệ
// thống (Admin đã có quyền). Hàm tạo lõi (create-task-core.ts) dùng để: đưa space vào danh sách chọn (listAreaSpaces), bỏ kiểm quyền tạo
// của space (resolveClientsTaskTarget / planWorkItemCreate — kiểm lại ở đây), và tự thêm CEO làm Thành viên space khi tạo việc đầu tiên ở
// space mình chưa vào (writeTaskCore) — để CEO thấy / mở / sửa được việc mình vừa tạo như mọi thành viên.

/** Ngoại lệ CEO áp cho Không gian `area` của người gọi. */
export function ceoOpensAreaFor(session: AuthzSession, actor: AreaActor, area: WorkAreaValue): boolean {
  return !isSystemAdmin(session) && !isAiCaller() && ceoOpensArea(actor, area);
}

export interface CeoOpenSpace {
  area: WorkAreaValue;
  /** CEO đã là thành viên space (khi tạo việc không cần thêm vào). */
  member: boolean;
}

/**
 * Space `spaceId` là space riêng của 1 Không gian CEO được mở (CRM / FIN / PEP) và người gọi được ngoại lệ CEO → Không gian + đã là thành
 * viên chưa; không → null (dùng luật thường). Space loại người gọi bị chặn (OGS-146) → null. 2 truy vấn.
 */
export async function ceoOpenSpaceOf(session: AuthzSession, spaceId: unknown): Promise<CeoOpenSpace | null> {
  if (isSystemAdmin(session) || isAiCaller() || !isId(spaceId)) return null;
  const userId = session.user.id;
  const [roles, space] = await Promise.all([
    db.userRoleAssignment.findMany({ where: { userId }, select: { role: { select: { key: true, isAdmin: true } } } }),
    db.space.findUnique({ where: { id: spaceId }, select: { key: true, type: true, members: { where: { userId }, select: { userId: true } } } }),
  ]);
  if (!space || isSpaceTypeBlockedFor(session, space.type)) return null;
  const actor: AreaActor = { isAdmin: roles.some((r) => r.role.isAdmin), roleKeys: roles.map((r) => r.role.key) };
  const area = CEO_OPEN_AREAS.find((a) => isAreaHomeSpace(a, space.key));
  if (!area || !ceoOpensArea(actor, area)) return null;
  return { area, member: space.members.length > 0 };
}
