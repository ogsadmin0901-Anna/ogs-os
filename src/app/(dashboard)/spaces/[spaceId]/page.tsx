import { notFound } from "next/navigation";
import { getWorkItems } from "@/actions/work-items";
import { getEpics } from "@/actions/epics";
import { getSprints } from "@/actions/sprints";
import { getReleases } from "@/actions/releases";
import { getSpace, getSpaceMembers, getWorkItemTypes } from "@/actions/spaces";
import { withAgentsLast } from "@/lib/system-users-server";
import { requireAuth } from "@/lib/require-auth";
import { canAccessSpace } from "@/lib/authz";
import { parseBacklogFilters } from "@/lib/backlog-filter";
import { ActionError } from "@/lib/action-error";
import { listProjects } from "@/actions/projects";
import { SpaceBacklog } from "@/components/spaces/space-backlog";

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

  const [allItems, sprints, members, epics, releases, workItemTypes] = await Promise.all([
    getWorkItems({ spaceId, excludeEpics: true }),
    getSprints(spaceId),
    // Ô người làm có nhóm "Agent" (bot AI) dưới người thật.
    getSpaceMembers(spaceId).then(withAgentsLast),
    getEpics({ spaceId }),
    getReleases(spaceId),
    getWorkItemTypes(spaceId),
  ]);

  // Dự án của space (space không có tính năng dự án → ActionError → không hiện nút Dự án).
  let projects: { id: string; name: string; epicIds: string[] }[] = [];
  try {
    projects = (await listProjects({ spaceId })).projects.map((p) => ({ id: p.id, name: p.name, epicIds: p.epicIds ?? [] }));
  } catch (err) {
    if (!(err instanceof ActionError)) throw err;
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
      spaceId={spaceId}
      spaceKey={space.key}
      currentUserId={currentUserId}
      // Bộ lọc đọc từ URL (?q=&assignee=me,none&product=&type=&version=&epic=) — reload / chia sẻ link giữ lọc.
      initialFilters={parseBacklogFilters(sp, currentUserId)}
    />
  );
}
