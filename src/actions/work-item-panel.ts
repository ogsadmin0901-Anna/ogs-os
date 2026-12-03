"use server";

import { db } from "@/lib/db";
import { getWorkItem } from "@/actions/work-items";
import { getSpaceMembers, getWorkItemTypes } from "@/actions/spaces";
import { withAgentsLast } from "@/lib/system-users-server";
import { getEpics } from "@/actions/epics";
import { getSprints } from "@/actions/sprints";
import { getReleases } from "@/actions/releases";
import { ActionError } from "@/lib/action-error";
import { requireAuth } from "@/lib/require-auth";
import { assertWorkItemAccess, WORK_ITEM_NOT_FOUND } from "@/lib/authz";

/**
 * Gom 1 work item + toàn bộ metadata của SPACE chứa nó (members, epics, types, sprints, releases) để mở
 * <WorkItemDetailPanel/> từ ngữ cảnh KHÔNG đứng trong một space cố định (item có thể thuộc space bất kỳ mà người xem
 * là thành viên).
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
    select: { key: true },
  });

  const [members, epics, workItemTypes, sprints, releases] = await Promise.all([
    // Ô người làm có nhóm "Agent" (bot AI) dưới người thật.
    getSpaceMembers(spaceId).then(withAgentsLast),
    // Ô chọn Epic của panel việc mở thẳng: gồm Epic PO đề xuất chưa duyệt (việc có thể đang nằm trong đó).
    getEpics({ spaceId, includeProposals: true }),
    getWorkItemTypes(spaceId),
    getSprints(spaceId),
    getReleases(spaceId),
  ]);

  return {
    item,
    members,
    epics,
    workItemTypes,
    sprints,
    releases,
    spaceId,
    spaceKey: space?.key ?? "TASK",
  };
}
