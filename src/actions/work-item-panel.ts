"use server";

import { db } from "@/lib/db";
import { getWorkItem } from "@/actions/work-items";
import { getSpaceMembers, getWorkItemTypes } from "@/actions/spaces";
import { withAgentsForSpace, withoutSystemUsers } from "@/lib/system-users-server";
import { getEpics } from "@/actions/epics";
import { getSprints } from "@/actions/sprints";
import { getReleases } from "@/actions/releases";
import { getPipelineStages, getCustomers } from "@/actions/crm";
import { sortDealStages } from "@/lib/crm/deal-model";
import { ActionError } from "@/lib/action-error";
import { requireAuth } from "@/lib/require-auth";
import { assertWorkItemAccess, WORK_ITEM_NOT_FOUND } from "@/lib/authz";

/**
 * Gom 1 work item + toàn bộ metadata của SPACE chứa nó (members, epics, types, sprints,
 * releases, stages, customers) để mở <WorkItemDetailPanel/> từ ngữ cảnh KHÔNG đứng trong
 * một space cố định (item có thể thuộc space bất kỳ mà người xem là thành viên).
 *
 * Kiểm quyền trước khi nạp gì: xem được item (thành viên space + security level, docs/AUTHZ.md), nên mọi
 * metadata bên dưới đều thuộc 1 space người gọi đọc được. fieldLayout thì panel tự load.
 */
export async function getWorkItemPanelData(workItemId: string) {
  const session = await requireAuth();
  const access = await assertWorkItemAccess(session, workItemId, "read");
  if (!access.spaceId) throw new ActionError(WORK_ITEM_NOT_FOUND);
  const spaceId = access.spaceId;
  const item = await getWorkItem(access.id);
  if (!item) throw new ActionError(WORK_ITEM_NOT_FOUND);

  const space = await db.space.findUnique({
    where: { id: spaceId },
    select: { key: true, type: true },
  });
  const isCrm = space?.type === "CRM";

  const [members, epics, workItemTypes, sprints, releases, stages, customers] = await Promise.all([
    // Ô người làm có nhóm "Agent" (bot AI) dưới người thật — chỉ ở space OGS (OGS-145); CRM / space khác chỉ người thật.
    getSpaceMembers(spaceId).then((people) => (isCrm ? withoutSystemUsers(people) : withAgentsForSpace(spaceId, people))),
    // Ô chọn Epic của panel việc mở thẳng: gồm Epic PO đề xuất chưa duyệt (việc có thể đang nằm trong đó).
    isCrm ? Promise.resolve([]) : getEpics({ spaceId, includeProposals: true }),
    getWorkItemTypes(spaceId),
    isCrm ? Promise.resolve([]) : getSprints(spaceId),
    isCrm ? Promise.resolve([]) : getReleases(spaceId),
    isCrm ? getPipelineStages(spaceId).then((s) => sortDealStages(s)) : Promise.resolve([]),
    isCrm ? getCustomers(spaceId) : Promise.resolve([]),
  ]);

  return {
    item,
    members,
    epics,
    workItemTypes,
    sprints,
    releases,
    stages,
    customers,
    spaceId,
    spaceKey: space?.key ?? (isCrm ? "CRM" : "TASK"),
  };
}
