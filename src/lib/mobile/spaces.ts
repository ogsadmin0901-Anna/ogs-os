import "server-only";
import { getSpace, getSpaces } from "@/actions/spaces";
import { getSprints } from "@/actions/sprints";
import { getWorkItems } from "@/actions/work-items";
import { canAccessSpace } from "@/lib/authz";
import type { AuthSession } from "@/lib/require-auth";
import { MobileApiError } from "@/lib/mobile/api";
import { isHiddenSpaceType } from "@/lib/space-types";
import { MOBILE_ERROR } from "@/lib/mobile/errors";
import { isBacklogSpaceType, matchesMobileSpaceType, toMobileBacklog, type MobileBacklog } from "@/lib/mobile/spaces-model";

// Màn Backlog cho Ogs OS App (EXC-1466); danh sách space: GET /spaces?type=SCRUM (listSpaces bên dưới — OGS-149: gồm cả space CRM
// như Clients, vì việc / dự án của nhân viên nằm ở đó).
// Chạy TRONG runAsMobileUser (lib/mobile/api.ts) nên gọi lại đúng server action mà tab Backlog /spaces/<id> trên Web dùng
// (getSprints + getWorkItems) — cùng kiểm quyền (thành viên space hoặc ADMIN, security level của việc). Chỉ đổi dạng dữ liệu
// (lib/mobile/spaces-model.ts).

export interface MobileSpaceListItem {
  id: string;
  name: string;
  key: string;
  type: string;
}

/**
 * Space người dùng xem được — như danh sách space của Web (thành viên; ADMIN: mọi space). `type` = lọc theo loại; SCRUM = mọi space
 * có Backlog (Scrum + CRM — matchesMobileSpaceType). DISCOVERY đã ngừng không trả.
 */
export async function listSpaces(type: string | null): Promise<MobileSpaceListItem[]> {
  const wanted = type?.trim().toUpperCase() || null;
  const spaces = await getSpaces();
  return spaces
    .filter((s) => !isHiddenSpaceType(s.type) && matchesMobileSpaceType(s.type, wanted))
    .map((s) => ({ id: s.id, name: s.name, key: s.key, type: s.type }));
}

/** Backlog của 1 space như tab Backlog trên Web. Không có quyền (hoặc space không tồn tại) → 403. */
export async function spaceBacklog(session: AuthSession, spaceId: string): Promise<MobileBacklog> {
  // Kiểm quyền TRƯỚC (getWorkItems / getSprints trả rỗng khi không có quyền — app phải phân biệt được với space trống).
  if (!(await canAccessSpace(session, spaceId))) throw new MobileApiError(403, MOBILE_ERROR.SPACE_FORBIDDEN, "forbidden");
  const space = await getSpace(spaceId);
  if (!space) throw new MobileApiError(403, MOBILE_ERROR.SPACE_FORBIDDEN, "forbidden");
  if (!isBacklogSpaceType(space.type)) throw new MobileApiError(400, MOBILE_ERROR.NO_BACKLOG);
  // OGS-118: như Backlog web — nhân viên không nhận việc agent không liên quan (app chưa có bộ chuyển). Space CRM (OGS-149): như web,
  // không sprint, không lọc agent.
  const isCrm = space.type === "CRM";
  const [sprints, items] = await Promise.all([
    isCrm ? Promise.resolve([]) : getSprints(spaceId),
    getWorkItems({ spaceId, excludeEpics: true, staffAgentFilter: !isCrm }),
  ]);
  return toMobileBacklog({ id: space.id, key: space.key, name: space.name }, sprints, items);
}
