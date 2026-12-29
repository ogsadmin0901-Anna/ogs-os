import { notFound, redirect } from "next/navigation";
import { getWorkItems } from "@/actions/work-items";
import { getEpics } from "@/actions/epics";
import { getSprints } from "@/actions/sprints";
import { getReleases } from "@/actions/releases";
import { getSpace, getSpaceMembers, getWorkItemTypes } from "@/actions/spaces";
import { withAgentsForSpace, withoutSystemUsers } from "@/lib/system-users-server";
import { getPipelineStages, getCustomers } from "@/actions/crm";
import { sortDealStages } from "@/lib/crm/deal-model";
import { requireAuth } from "@/lib/require-auth";
import { canAccessSpace } from "@/lib/authz";
import { parseBacklogFilters } from "@/lib/backlog-filter";
import { ActionError } from "@/lib/action-error";
import { listProjects } from "@/actions/projects";
import { SpaceBacklog } from "@/components/spaces/space-backlog";
import { getWorkKindContext } from "@/lib/work-kind/work-kind-server";
import { isSystemAdmin } from "@/lib/permissions";
import { isHrFinSpaceType } from "@/lib/hr-fin/hr-fin-model";
import { isProjectSpaceType, legacyWorkRedirect } from "@/lib/space-work-filter";
import { isSimpleSpaceType } from "@/lib/space-types";

export default async function SpaceDefaultPage({
  params,
  searchParams,
}: {
  params: Promise<{ spaceId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ spaceId }, sp] = await Promise.all([params, searchParams]);
  // Kiểm thành viên TRƯỚC mọi lần đọc dữ liệu (tuần tự, không nằm trong Promise.all): layout render song song với page
  // nên guard ở layout không ngăn page nạp dữ liệu vào RSC payload. Người ngoài space / space không tồn tại → 404.
  const session = await requireAuth();
  if (!(await canAccessSpace(session, spaceId))) notFound();
  const currentUserId = session.user.id;
  const space = await getSpace(spaceId);
  if (!space) notFound();
  // Space HR & FIN (OGS-148) không có Backlog — mở tab Việc.
  if (isHrFinSpaceType(space.type)) redirect(`/spaces/${spaceId}/board`);

  // Scrum và CRM dùng chung backlog trên WorkItem; CRM thêm pipeline stage (mục theo stage) + khách hàng (ô Customer của deal).
  const isCrm = space.type === "CRM";
  // OGS-355: mẫu Đơn giản (space General) — chỉ danh sách việc: không sprint, nhóm việc lớn, bản phát hành, dự án.
  const simple = isSimpleSpaceType(space.type);
  // OGS-284: space loại Dự án — tab "Danh sách" (bộ lọc chung của 4 tab). Link có tham số cũ (?scope=, ?pic=…) đổi sang tham số mới.
  const projectMode = isProjectSpaceType(space.type);
  if (projectMode) {
    const legacy = legacyWorkRedirect(`/spaces/${spaceId}`, sp);
    if (legacy) redirect(legacy);
  }
  // OGS-118: bộ chuyển Người / Agent AI (space Scrum) — nhân viên không nhận việc agent không liên quan (lọc ở server).
  const [allItems, sprints, members, epics, releases, workItemTypes, stages, customers, workKind] = await Promise.all([
    getWorkItems({ spaceId, excludeEpics: true, staffAgentFilter: !isCrm }),
    isCrm || simple ? Promise.resolve([]) : getSprints(spaceId),
    // Ô người làm có nhóm "Agent" (bot AI) dưới người thật — trừ space CRM (deal: chỉ người thật).
    getSpaceMembers(spaceId).then((people) => (isCrm ? withoutSystemUsers(people) : withAgentsForSpace(spaceId, people))),
    isCrm || simple ? Promise.resolve([]) : getEpics({ spaceId }),
    isCrm || simple ? Promise.resolve([]) : getReleases(spaceId),
    getWorkItemTypes(spaceId),
    isCrm ? getPipelineStages(spaceId).then((s) => sortDealStages(s)) : Promise.resolve([]),
    isCrm ? getCustomers(spaceId) : Promise.resolve([]),
    isCrm ? Promise.resolve(null) : getWorkKindContext(session, space.key),
  ]);

  // Dự án của space (space không có tính năng dự án → ActionError → không hiện nút Dự án).
  let projects: { id: string; name: string; epicIds: string[] }[] = [];
  if (!isCrm && !simple) {
    try {
      projects = (await listProjects({ spaceId })).projects.map((p) => ({ id: p.id, name: p.name, epicIds: p.epicIds ?? [] }));
    } catch (err) {
      if (!(err instanceof ActionError)) throw err;
    }
  }

  return (
    <SpaceBacklog
      projects={projects}
      workItems={allItems}
      sprints={sprints as Parameters<typeof SpaceBacklog>[0]["sprints"]}
      members={members}
      epics={epics as Parameters<typeof SpaceBacklog>[0]["epics"]}
      releases={releases as Parameters<typeof SpaceBacklog>[0]["releases"]}
      workItemTypes={workItemTypes}
      stages={stages.map((s) => ({ id: s.id, name: s.name, color: s.color }))}
      customers={customers.map((c) => ({ id: c.id, name: c.name, company: c.company }))}
      spaceId={spaceId}
      spaceKey={space.key}
      currentUserId={currentUserId}
      workKind={workKind}
      spaceType={space.type}
      viewerIsAdmin={isSystemAdmin(session)}
      projectMode={projectMode}
      // Bộ lọc đọc từ URL (?q=&assignee=me,none&product=&type=&version=&epic=) — reload / chia sẻ link giữ lọc.
      initialFilters={parseBacklogFilters(sp, currentUserId)}
    />
  );
}
