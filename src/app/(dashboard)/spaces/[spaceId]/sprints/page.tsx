import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { canAccessSpace } from "@/lib/authz";
import { isProjectSpaceType, sprintsRedirectHref } from "@/lib/space-work-filter";
import { SprintsView } from "./sprints-view";

// OGS-284: space loại Dự án không còn tab Sprint — sprint chỉ còn là 1 bộ lọc của Danh sách (bắt đầu / hoàn thành / mục tiêu sprint ở menu
// ⋯ cạnh nút Lọc). Link cũ /sprints → Danh sách lọc sprint đang chạy. Trang chi tiết 1 sprint (/sprints/<id>) vẫn mở như cũ.
// Space khác (CRM / HR & FIN — không có tab Sprint) giữ trang cũ (SprintsView).
export default async function SprintsPage({
  params,
  searchParams,
}: {
  params: Promise<{ spaceId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ spaceId }, sp, session] = await Promise.all([params, searchParams, requireAuth()]);
  if (await canAccessSpace(session, spaceId)) {
    const space = await db.space.findUnique({ where: { id: spaceId }, select: { type: true } });
    if (space && isProjectSpaceType(space.type)) {
      const active = await db.sprint.findFirst({ where: { spaceId, status: "ACTIVE" }, select: { id: true }, orderBy: { startDate: "desc" } });
      redirect(sprintsRedirectHref(spaceId, sp, active?.id ?? null));
    }
  }
  return <SprintsView />;
}
