import "server-only";
import { db } from "@/lib/db";
import { isId } from "@/lib/ids";
import { canAccessSpace, type AuthzSession } from "@/lib/authz";
import { movedProjectHref } from "@/lib/spaces/space-link-model";

/**
 * Link dự án cũ /spaces/<linkSpaceId>/projects/<projectId> (OGS-149): dự án đã chuyển sang space khác mà người xem vào được
 * (thành viên / Admin) → link trang dự án ở space mới; còn lại → null (trang báo chung, không lộ dự án / space nào có thật).
 * Chỉ đọc, không đổi dữ liệu. Dự án Riêng tư: trang dự án ở space mới tự kiểm tiếp.
 */
export async function findMovedProjectHref(
  session: AuthzSession,
  linkSpaceId: string,
  projectId: unknown,
  search?: string,
): Promise<string | null> {
  if (!isId(projectId)) return null;
  const row = await db.spaceProject.findUnique({ where: { id: projectId }, select: { spaceId: true } });
  const projectSpaceId = row?.spaceId ?? null;
  const canOpenProjectSpace =
    projectSpaceId !== null && projectSpaceId !== linkSpaceId ? await canAccessSpace(session, projectSpaceId) : false;
  return movedProjectHref({ linkSpaceId, projectId, projectSpaceId, canOpenProjectSpace, search });
}
