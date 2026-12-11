"use server";

import { requireAuth } from "@/lib/require-auth";
import { isId } from "@/lib/ids";
import { findMovedProjectHref } from "@/lib/spaces/space-link-server";

/**
 * Trang báo "không mở được" của /spaces/<id>/… (OGS-149) hỏi: link dự án cũ đã chuyển space chưa? Có và người xem vào được space
 * mới → link trang dự án ở space mới; còn lại null. Chỉ đọc.
 */
export async function resolveMovedProjectHref(linkSpaceId: unknown, projectId: unknown, search?: unknown): Promise<string | null> {
  const session = await requireAuth();
  if (!isId(linkSpaceId) || !isId(projectId)) return null;
  const query = typeof search === "string" && search.length <= 2000 ? search : undefined;
  return findMovedProjectHref(session, linkSpaceId, projectId, query);
}
