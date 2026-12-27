import dynamic from "next/dynamic";
import { redirect } from "next/navigation";
import { isProjectSpaceType, legacyWorkRedirect, timelineRedirectHref } from "@/lib/space-work-filter";
import { getEpics } from "@/actions/epics";
import { getWorkItems } from "@/actions/work-items";
import { getSprints } from "@/actions/sprints";
import { getReleases } from "@/actions/releases";
import { getProducts } from "@/actions/lookups";
import { getSpace, getSpaceMembers, getWorkItemTypes } from "@/actions/spaces";
import { withAgentsForSpace } from "@/lib/system-users-server";
import { getSpaceTimelineGoals } from "@/actions/goal-epics";
import { requireAuth } from "@/lib/require-auth";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { listProjects, getProjectDetail } from "@/actions/projects";
import { TimelineProjectGoals } from "@/components/projects/project-goals";
import type { ProjectDetail, ProjectSummary } from "@/lib/projects/types";
import { planReviewRefs } from "@/lib/projects/plan-review-refs";
import { getDevSpaceCreateGuard, getWorkKindContext } from "@/lib/work-kind/work-kind-server";

const SpaceTimeline = dynamic(() => import("@/components/spaces/space-timeline").then((m) => m.SpaceTimeline), {
  loading: () => <div className="h-96 animate-pulse rounded-xl bg-slate-100" />,
});

export default async function SpaceTimelinePage({ params, searchParams }: { params: Promise<{ spaceId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [{ spaceId }, sp] = await Promise.all([params, searchParams]);
  const projectParam = typeof sp.project === "string" ? sp.project : null;
  const session = await requireAuth();
  // OGS-284: space Scrum — Dòng thời gian gộp vào tab Lộ trình (/roadmap), link cũ chuyển sang (giữ lọc chung). Space Dự án khác: trang
  // này chính là tab Lộ trình — link có tham số cũ đổi sang tham số mới. CRM giữ nguyên.
  const spaceType = (await db.space.findUnique({ where: { id: spaceId }, select: { type: true } }).catch(() => null))?.type ?? null;
  if (spaceType === "SCRUM") redirect(timelineRedirectHref(spaceId, sp));
  const shareFilters = isProjectSpaceType(spaceType);
  if (shareFilters) {
    const legacy = legacyWorkRedirect(`/spaces/${spaceId}/timeline`, sp);
    if (legacy) redirect(legacy);
  }
  const [space, epics, stories, sprints, releases, products, members, workItemTypes, goalData] = await Promise.all([
    getSpace(spaceId),
    getEpics({ spaceId }),
    // OGS-118: nhân viên không nhận việc agent không liên quan (lọc ở server).
    getWorkItems({ spaceId, staffAgentFilter: true }),
    getSprints(spaceId),
    getReleases(spaceId),
    getProducts(),
    // Ô người làm có nhóm "Agent" (bot AI, isAgent) dưới người thật.
    // OGS-145: Agent chỉ chọn được ở space OGS (withAgentsForSpace).
    getSpaceMembers(spaceId).then((people) => withAgentsForSpace(spaceId, people)),
    getWorkItemTypes(spaceId),
    getSpaceTimelineGoals(spaceId),
  ]);

  // Dự án của space (space không có tính năng dự án → ActionError → không hiện ô). Dự án trên link không xem được = chưa chọn.
  let projects: { id: string; name: string }[] = [];
  let summaries: ProjectSummary[] = [];
  try {
    summaries = (await listProjects({ spaceId })).projects;
    projects = summaries.map((p) => ({ id: p.id, name: p.name }));
  } catch (err) {
    if (!(err instanceof ActionError)) throw err;
  }
  let detail: ProjectDetail | null = null;
  if (projectParam && projects.some((p) => p.id === projectParam)) {
    try {
      detail = await getProjectDetail({ spaceId, id: projectParam });
    } catch (err) {
      if (!(err instanceof ActionError)) throw err;
    }
  }
  let tlEpics = epics;
  let tlItems = stories;
  if (detail) {
    const epicIds = new Set(detail.groups.map((g) => g.id));
    tlEpics = epics.filter((e) => epicIds.has(e.id));
    tlItems = stories.filter((w) => w.parentId !== null && epicIds.has(w.parentId));
  }

  // Người giao được = thành viên space + ADMIN (server nhận ADMIN dù không là thành viên). ADMIN đang xem mà không là
  // thành viên → thêm chính họ, để chọn / mặc định "giao cho người tạo" hoạt động ở mọi space (kể cả space 0 thành viên).
  const [workKind, createGuard] = space
    ? await Promise.all([getWorkKindContext(session, space.key), getDevSpaceCreateGuard(space.key)])
    : [null, null];

  let assignable = members;
  if (session.user.role === "ADMIN" && !members.some((m) => m.id === session.user.id)) {
    const me = await db.user.findUnique({ where: { id: session.user.id }, select: { id: true, name: true, role: true, avatarUrl: true } });
    if (me) assignable = [...members, { ...me, isAgent: false }];
  }

  return <SpaceTimeline shareFilters={shareFilters} epics={tlEpics} workItems={tlItems} projectId={detail?.id ?? null} canEditProject={detail?.canEdit ?? false} workKind={workKind} createGuard={createGuard} projectSummaries={summaries.filter((p) => !detail || p.id === detail.id)} projectPicker={projects.length > 0 ? { projects, selectedId: detail?.id ?? null } : null} belowFilters={detail ? <TimelineProjectGoals detail={detail} /> : null} sprints={sprints} releases={releases} products={products} members={assignable} spaceKey={space?.key ?? ""} spaceId={spaceId} workItemTypes={workItemTypes} goals={goalData.goals} canViewGoals={goalData.canView} currentUserId={session.user.id} planReview={detail ? { projectId: detail.id, canReview: detail.plan.canReview, items: planReviewRefs(detail.groups) } : null} />;
}
