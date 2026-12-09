"use server";

import { z } from "zod";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { parseInput } from "@/lib/validations/goal";
import { readableWorkItemWhere } from "@/lib/authz";
import { IN_DELIVERY } from "@/lib/intake";
import { EPIC_TYPE_NAME } from "@/lib/epic-type";
import { OPEN_STATUS } from "@/lib/work-item-status";
import { loadProjectAccess } from "@/lib/projects/project-access";
import { visibleWorkWhere } from "@/lib/projects/plan-visibility";
import { displayCode, legacyCode } from "@/lib/work-item-task-code";
import { buildProgress, taskDueIso, type ProjectProgress } from "@/lib/projects/project-progress-model";

// Tab "Tiến độ" của trang dự án (OGS-66): việc còn mở của các Epic trong dự án chia Quá hạn / Hôm nay / Tuần này (giờ VN), khối Bị chặn
// kèm lý do, Mốc chưa có người phụ trách. Luật: lib/projects/project-progress-model.ts. Quyền: ai XEM được dự án (loadProjectAccess) —
// việc / Epic vẫn lọc theo quyền xem việc (security level) + bỏ việc PO đề xuất chưa duyệt / còn ở Discovery.

const idSchema = z.string().trim().min(1).max(40);
/** Số việc tối đa nạp cho 1 dự án (việc còn mở). */
const PROGRESS_TASKS_MAX = 3000;

export async function getProjectProgress(projectId: string): Promise<ProjectProgress> {
  const session = await requireAuth();
  const id = parseInput(idSchema, projectId);
  await loadProjectAccess(session, id);
  const readable = readableWorkItemWhere(session);
  const epics = await db.workItem.findMany({
    where: { AND: [readable, visibleWorkWhere(), { projectGroup: { projectId: id } }, { workItemType: { name: EPIC_TYPE_NAME } }] },
    select: {
      id: true, title: true, status: true, assigneeId: true, deliveryDate: true, spaceId: true, taskCode: true, taskNumber: true,
      space: { select: { key: true } },
    },
  });
  const epicTitle = new Map(epics.map((e) => [e.id, e.title]));
  const tasks = epics.length === 0
    ? []
    : await db.workItem.findMany({
        where: { AND: [readable, visibleWorkWhere(), IN_DELIVERY, { parentId: { in: epics.map((e) => e.id) }, status: OPEN_STATUS }] },
        select: {
          id: true, title: true, status: true, spaceId: true, taskCode: true, taskNumber: true, parentId: true,
          deadline: true, deadlineAt: true, blockedReason: true,
          assignee: { select: { id: true, name: true } },
          space: { select: { key: true } },
        },
        take: PROGRESS_TASKS_MAX,
      });
  return buildProgress(
    tasks.map((t) => ({
      id: t.id,
      spaceId: t.spaceId,
      code: displayCode(t, legacyCode(t.space?.key, t.taskNumber)),
      title: t.title,
      status: t.status,
      assignee: t.assignee,
      due: taskDueIso(t),
      epicTitle: t.parentId ? (epicTitle.get(t.parentId) ?? null) : null,
      blockedReason: t.blockedReason,
    })),
    epics.map((e) => ({
      id: e.id,
      spaceId: e.spaceId,
      code: displayCode(e, legacyCode(e.space?.key, e.taskNumber)),
      title: e.title,
      status: e.status,
      assigneeId: e.assigneeId,
      deliveryDate: e.deliveryDate ? e.deliveryDate.toISOString().slice(0, 10) : null,
    })),
    new Date(),
  );
}
