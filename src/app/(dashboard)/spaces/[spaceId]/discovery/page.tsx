import { notFound, redirect } from "next/navigation";
import { isFeedbackBoardSpaceKey } from "@/lib/feedback-space";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { canAccessSpace } from "@/lib/authz";
import { parseBacklogFilters } from "@/lib/backlog-filter";
import { DISCOVERY_SPACE_TYPE, DISCOVERY_STATE_PARAM, parseDiscoverySection } from "@/lib/intake";
import { getDiscoveryItems } from "@/actions/work-item-intake";
import { getEpics } from "@/actions/epics";
import { getSprints } from "@/actions/sprints";
import { getReleases } from "@/actions/releases";
import { getSpaceMembers, getWorkItemTypes } from "@/actions/spaces";
import { withoutSystemUsers } from "@/lib/system-users-server";
import { spaceProjectOptions } from "@/lib/discovery-info";
import { WorkItemIntakeView } from "@/components/spaces/intake/work-item-intake-view";
import { DiscussionProposals } from "@/components/discussion/discussion-proposals";
import { DISCUSSION_PARAM } from "@/lib/discussion/ui-helpers";
import { discoveryRedirectHref, isProjectSpaceType } from "@/lib/space-work-filter";

// Tab Discovery (docs/_handoff-2026-10-21/feature-decisions-2026-10-21.md): đề xuất User Story + quyết định làm / không
// làm, như một Backlog riêng. Chỉ space SCRUM; ?state=proposed|next|later|accepted|declined + bộ lọc kiểu Backlog trên URL.
export default async function SpaceDiscoveryPage({
  params,
  searchParams,
}: {
  params: Promise<{ spaceId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ spaceId }, sp] = await Promise.all([params, searchParams]);
  // Kiểm thành viên TRƯỚC mọi lần đọc dữ liệu (tuần tự): layout render song song với page nên guard ở layout không
  // ngăn page nạp dữ liệu vào RSC payload. Người ngoài space / space không tồn tại / không phải Scrum → 404.
  const session = await requireAuth();
  if (!(await canAccessSpace(session, spaceId))) notFound();
  const space = await db.space.findUnique({ where: { id: spaceId }, select: { key: true, type: true } });
  // OGS-284: tab Khám phá đã ẩn — link cũ của tab (không trỏ vào 1 mục / nhóm việc / phiên trao đổi) về tab Danh sách, giữ lọc chung.
  // Link từ thẻ Lộ trình / panel nhóm việc (?epic=, ?state=) và ?discussion= vẫn mở trang này để quyết định đề xuất.
  if (space && isProjectSpaceType(space.type)) {
    const listHref = discoveryRedirectHref(spaceId, sp);
    if (listHref) redirect(listHref);
  }
  if (!space || space.type !== DISCOVERY_SPACE_TYPE) notFound();
  // Space có bảng Feedback (QMSDEV, Execution…): tab Discovery là trang Feedback.
  // Giữ `?discussion=` (link phiên trao đổi với Claude) → bảng Feedback mở sẵn hộp duyệt.
  if (isFeedbackBoardSpaceKey(space.key)) {
    const discussion = sp[DISCUSSION_PARAM];
    const query = typeof discussion === "string" ? `?${DISCUSSION_PARAM}=${encodeURIComponent(discussion)}` : "";
    redirect(`/spaces/${spaceId}/feedback${query}`);
  }
  const currentUserId = session.user.id;

  const [data, allMembers, epics, workItemTypes, sprints, releases, products, projects] = await Promise.all([
    getDiscoveryItems(spaceId),
    getSpaceMembers(spaceId),
    getEpics({ spaceId }),
    getWorkItemTypes(spaceId),
    getSprints(spaceId),
    getReleases(spaceId),
    // Danh mục sản phẩm dùng chung (như trang Feedback) — chỉ id + tên, cho hộp đề xuất.
    db.product.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    // Dự án của space — hộp "Làm ngay" bắt chọn dự án (spec 2026-11-10 mục 4.4).
    spaceProjectOptions(session, spaceId),
  ]);
  // Danh sách chọn người không gồm tài khoản hệ thống (admin); avatar người xem vẫn tra trên đủ thành viên.
  const members = await withoutSystemUsers(allMembers);

  return (
    <div className="space-y-3">
      {/* Phiên trao đổi với Claude còn US chờ duyệt (?discussion=<id> mở sẵn hộp duyệt). */}
      <DiscussionProposals spaceId={spaceId} />
      <WorkItemIntakeView
        spaceId={spaceId}
        spaceKey={space.key}
        spaceType={space.type}
        currentUser={{ id: currentUserId, name: session.user.name ?? "Tôi", avatarUrl: allMembers.find((m) => m.id === currentUserId)?.avatarUrl ?? null }}
        data={data}
        members={members.map((m) => ({ id: m.id, name: m.name, avatarUrl: m.avatarUrl ?? null }))}
        epics={epics.map((e) => ({ id: e.id, title: e.title, status: e.status, goal: e.goal, product: e.product }))}
        products={products}
        projects={projects}
        workItemTypes={workItemTypes.map((t) => ({ id: t.id, name: t.name, icon: t.icon, color: t.color }))}
        sprints={sprints.filter((s) => s.status !== "COMPLETED").map((s) => ({ id: s.id, name: s.name }))}
        releases={releases.map((r) => ({ id: r.id, name: r.name }))}
        initialFilters={parseBacklogFilters(sp, currentUserId)}
        initialSection={parseDiscoverySection(sp[DISCOVERY_STATE_PARAM])}
      />
    </div>
  );
}
