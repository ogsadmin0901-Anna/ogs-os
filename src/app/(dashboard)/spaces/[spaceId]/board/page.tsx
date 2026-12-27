import { notFound, redirect } from "next/navigation";
import { getWorkItems } from "@/actions/work-items";
import { getEpics } from "@/actions/epics";
import { getSprints } from "@/actions/sprints";
import { getReleases } from "@/actions/releases";
import { listProjects } from "@/actions/projects";
import { ActionError } from "@/lib/action-error";
import { isProjectSpaceType, legacyWorkRedirect } from "@/lib/space-work-filter";
import type { BoardFilterData } from "@/components/spaces/space-board";
import { getSpace, getSpaceMembers, getWorkItemTypes } from "@/actions/spaces";
import { withAgentsForSpace } from "@/lib/system-users-server";
import { requireAuth } from "@/lib/require-auth";
import { canAccessSpace } from "@/lib/authz";
import { SpaceBoard } from "@/components/spaces/space-board";
import { getWorkKindContext } from "@/lib/work-kind/work-kind-server";
import { HrFinWorkView } from "@/components/hr-fin/hr-fin-work-view";
import { isHrFinSpaceType } from "@/lib/hr-fin/hr-fin-model";

// Board 6 cột trạng thái (OGS-35): Cần làm · Đang làm · Chờ duyệt · Xong · Bị chặn · Hủy. Cùng bản ghi việc với Backlog / Calendar /
// CRM — đổi trạng thái ở đâu cũng thấy ở đây. Kéo thẻ = updateWorkItem (máy chủ kiểm PIC / lý do bị chặn / minh chứng).
// OGS-284: space loại Dự án — 5 cột (không Đã huỷ), bộ lọc chung với Danh sách / Lộ trình (tham số URL — src/lib/space-work-filter.ts).
export default async function SpaceBoardPage({
  params,
  searchParams,
}: {
  params: Promise<{ spaceId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ spaceId }, sp] = await Promise.all([params, searchParams]);
  // Kiểm thành viên trước mọi lần đọc dữ liệu (như trang Backlog).
  const session = await requireAuth();
  if (!(await canAccessSpace(session, spaceId))) notFound();
  const space = await getSpace(spaceId);
  if (!space) notFound();
  if (isHrFinSpaceType(space.type)) return <HrFinWorkTab spaceId={spaceId} spaceKey={space.key} />;
  const projectMode = isProjectSpaceType(space.type);
  if (projectMode) {
    const legacy = legacyWorkRedirect(`/spaces/${spaceId}/board`, sp);
    if (legacy) redirect(legacy);
  }
  // OGS-118: bộ chuyển Người / Agent AI — nhân viên không nhận việc agent không liên quan (lọc ở server).
  const [items, members, workKind] = await Promise.all([
    getWorkItems({ spaceId, excludeEpics: true, staffAgentFilter: true }),
    // OGS-145: Agent chỉ chọn được ở space OGS.
    getSpaceMembers(spaceId).then((people) => withAgentsForSpace(spaceId, people)),
    getWorkKindContext(session, space.key),
  ]);
  const workItems = items.map((w) => ({
    id: w.id,
    title: w.title,
    status: w.status,
    priority: w.priority,
    points: w.points,
    taskNumber: w.taskNumber,
    taskCode: w.taskCode,
    epic: w.parent ? { id: w.parent.id, title: w.parent.title } : null,
    assignee: w.assignee,
    manager: w.manager,
    _count: w._count,
    subtasks: w.subtasks.map((s) => ({ status: s.status })),
    workItemType: w.workItemType ? { name: w.workItemType.name } : null,
    atRisk: w.atRisk,
    riskNote: w.riskNote,
    // OGS-281: nhãn giai đoạn AI trên dòng bản điện thoại.
    workStage: w.workStage,
    // OGS-284: trường để khớp bộ lọc chung (space Dự án).
    ...(projectMode && {
      parent: w.parent ? { id: w.parent.id, product: w.parent.product ?? null } : null,
      product: w.product ?? null,
      release: w.release ? { id: w.release.id } : null,
      workTypeId: w.workItemType?.id ?? null,
      sprintId: w.sprintId,
      deadline: w.deadline,
      subtaskPeople: w.subtasks.map((s) => ({ assignee: s.assignee, manager: s.manager ?? null })),
    }),
  }));
  const projectFilters = projectMode ? await loadBoardFilterData(spaceId, session.user.id) : null;
  return (
    <SpaceBoard
      workItems={workItems}
      members={members.map((m) => ({ id: m.id, name: m.name, role: m.role ?? "", avatarUrl: m.avatarUrl }))}
      spaceId={spaceId}
      spaceKey={space.key}
      workKind={workKind}
      projectFilters={projectFilters}
      // OGS-284: cột / trạng thái theo tên của khu Dự án (Hoàn thành, Tạm hoãn — cùng bộ tên với HR & FIN).
      statusNamespace={projectMode ? "common.workStatusHrFin" : "common.workStatus"}
    />
  );
}

/** OGS-284: tuỳ chọn của bộ lọc chung (Loại việc, Phiên bản, Nhóm việc, Sprint, Dự án) cho tab Bảng. */
async function loadBoardFilterData(spaceId: string, currentUserId: string): Promise<BoardFilterData> {
  const [epics, sprints, releases, types] = await Promise.all([getEpics({ spaceId }), getSprints(spaceId), getReleases(spaceId), getWorkItemTypes(spaceId)]);
  let projects: BoardFilterData["projects"] = [];
  try {
    projects = (await listProjects({ spaceId })).projects.map((p) => ({ id: p.id, name: p.name, epicIds: p.epicIds ?? [] }));
  } catch (err) {
    if (!(err instanceof ActionError)) throw err;
  }
  return {
    currentUserId,
    workTypes: types.filter((t) => t.name !== "Epic" && t.name !== "Subtask").map((t) => ({ id: t.id, name: t.name })),
    releases: releases.map((r) => ({ id: r.id, name: r.name })),
    epics: epics.map((e) => ({ id: e.id, title: e.title })),
    sprints: sprints.map((s) => ({ id: s.id, name: s.name, status: s.status })),
    projects,
  };
}

/** Tab "Việc" của space HR & FIN (OGS-148): Danh sách / Bảng + lọc Nhóm, Kỳ. Không lọc Người / Agent AI (agent không vào được space này). */
async function HrFinWorkTab({ spaceId, spaceKey }: { spaceId: string; spaceKey: string }) {
  const [items, members, types] = await Promise.all([
    getWorkItems({ spaceId, excludeEpics: true }),
    getSpaceMembers(spaceId).then((people) => withAgentsForSpace(spaceId, people)),
    getWorkItemTypes(spaceId),
  ]);
  const rows = items.map((w) => ({
    id: w.id,
    title: w.title,
    status: w.status,
    priority: w.priority,
    points: w.points,
    taskNumber: w.taskNumber,
    taskCode: w.taskCode,
    epic: w.parent ? { id: w.parent.id, title: w.parent.title } : null,
    assignee: w.assignee,
    manager: w.manager,
    _count: w._count,
    subtasks: w.subtasks.map((s) => ({ status: s.status })),
    workItemType: w.workItemType ? { name: w.workItemType.name } : null,
    atRisk: w.atRisk,
    riskNote: w.riskNote,
    workStage: w.workStage,
    opsGroup: w.opsGroup,
    periodKey: w.periodKey,
    reviewerId: w.reviewerId,
    deadline: w.deadline ? w.deadline.toISOString().slice(0, 10) : null,
  }));
  return (
    <HrFinWorkView
      items={rows}
      members={members.map((m) => ({ id: m.id, name: m.name, role: m.role ?? "", avatarUrl: m.avatarUrl, isAgent: m.isAgent }))}
      spaceId={spaceId}
      spaceKey={spaceKey}
      workTypes={types.filter((t) => t.name !== "Epic").map((t) => ({ id: t.id, name: t.name }))}
    />
  );
}
