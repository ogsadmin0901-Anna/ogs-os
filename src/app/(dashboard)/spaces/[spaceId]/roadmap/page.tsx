import { notFound, redirect } from "next/navigation";
import { canAccessSpace } from "@/lib/authz";
import { isProjectSpaceType, legacyWorkRedirect, withSharedParams } from "@/lib/space-work-filter";
import { ProductRoadmap } from "@/components/roadmap/product-roadmap";
import { getSpaceRoadmapScope } from "@/lib/product-roadmap-access";
import { parseProductKey } from "@/lib/product-roadmap-filters";
import { loadSpaceRoadmap } from "@/lib/product-roadmap-queries";
import { requireAuth } from "@/lib/require-auth";
import { db } from "@/lib/db";

/**
 * Tab Roadmap của space Scrum: mọi Epic + US/Task/Bug (đã quyết định làm) của space người xem đọc được (thành viên +
 * security level), lọc theo sản phẩm trong tab (?product=<id|none>, mặc định tất cả), trên lưới tháng của Timeline.
 * Bộ lọc còn lại (goal / người / tìm / nhóm / đã xong / chưa quyết định / tháng / thu phóng) đọc ở client từ URL.
 * Layout space đã chặn người ngoài, nhưng layout + page render song song → page tự kiểm trước khi nạp dữ liệu.
 */
export default async function SpaceRoadmapPage({
  params,
  searchParams,
}: {
  params: Promise<{ spaceId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ spaceId }, sp, session] = await Promise.all([params, searchParams, requireAuth()]);
  const scope = await getSpaceRoadmapScope(session, spaceId);
  if (!scope) {
    // OGS-284: space Dự án không phải Scrum — tab Lộ trình là trang Dòng thời gian (/timeline), giữ lọc chung.
    if (await canAccessSpace(session, spaceId)) {
      const space = await db.space.findUnique({ where: { id: spaceId }, select: { type: true } });
      if (space && space.type !== "SCRUM" && isProjectSpaceType(space.type)) {
        redirect(withSharedParams(`/spaces/${spaceId}/timeline`, sp));
      }
    }
    notFound();
  }
  // OGS-284: link có tham số cũ (?scope=, ?pic=…) → tham số lọc chung của khu Dự án & Công việc.
  const legacy = legacyWorkRedirect(`/spaces/${spaceId}/roadmap`, sp);
  if (legacy) redirect(legacy);
  const [data, me] = await Promise.all([
    loadSpaceRoadmap(scope, parseProductKey(sp.product)),
    db.user.findUnique({ where: { id: session.user.id }, select: { avatarUrl: true } }),
  ]);
  const currentUser = { id: session.user.id, name: session.user.name ?? "Tôi", avatarUrl: me?.avatarUrl ?? null };

  return (
    <section aria-label="Roadmap">
      <ProductRoadmap key={data.productKey} data={data} currentUser={currentUser} />
    </section>
  );
}
