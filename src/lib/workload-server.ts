import "server-only";
import type { Prisma, WorkItemStatus } from "@prisma/client";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { isSystemAdmin, type AuthzSession } from "@/lib/authz";
import { vnToday } from "@/lib/calendar-time";
import { completionMark, type StatusChange } from "@/lib/ceo/ceo-tasks-model";
import { workloadItemBaseWhere } from "@/lib/my-work";
import { myWorkScopes } from "@/lib/my-work-scope";
import { MY_WORK_SCOPE_DENIED } from "@/lib/my-work-scope-model";
import { getAgentAssigneeIds } from "@/lib/work-kind/work-kind-server";
import { SYSTEM_USERNAMES } from "@/lib/system-users";
import { itemKey } from "@/lib/time-block-queries";
import { dueTimeOf } from "@/lib/work-item-deadline-model";
import { workItemOpenHref } from "@/lib/my-work-item/my-work-item-model";
import { allWorkItemHref } from "@/lib/all-work/all-work-model";
import {
  WORKLOAD_OPEN_STATUSES,
  isOnTimeByOriginal,
  sortWorkloadTasks,
  summarizeWorkload,
  workloadTasks,
  workloadTeamUserIds,
  ymdOfDateColumn,
  type WorkloadContext,
  type WorkloadData,
  type WorkloadList,
  type WorkloadMember,
  type WorkloadMetric,
  type WorkloadScope,
  type WorkloadTaskRow,
} from "@/lib/workload-model";
import type { WorkloadPeriod } from "@/lib/workload-period-model";

// OGS-316 — Workload theo PIC: đọc DB rồi gọi luật thuần src/lib/workload-model.ts. Server-only, KHÔNG "use server" (action:
// src/actions/workload.ts). Số đếm (loadWorkload) và danh sách mở từ 1 số (loadWorkloadList) nạp CÙNG tập việc (loadFacts) và lọc bằng
// CÙNG hàm (matchesWorkloadMetric) → số khớp danh sách.
// Quyền: phạm vi Team / Toàn công ty kiểm theo tài khoản (myWorkScopes — như danh sách Việc của tôi); việc đọc qua `db` (lớp lọc Riêng
// tư) + workloadItemBaseWhere (cùng quyền xem với danh sách Việc của tôi ở phạm vi đó).

/** Trần an toàn số việc đọc 1 lần — vượt thì cờ `capped` + ghi cảnh báo. */
const WORKLOAD_CAP = 10000;
const ID_CHUNK = 1000;

const dbDay = (ymd: string): Date => new Date(`${ymd}T00:00:00.000Z`);

/** Phạm vi Workload người xem có được không (Team = Trưởng phòng, Toàn công ty = CEO / Admin). */
export async function assertWorkloadScope(session: AuthzSession, scope: WorkloadScope): Promise<void> {
  const scopes = await myWorkScopes(session);
  if (!scopes.includes(scope)) throw new ActionError(MY_WORK_SCOPE_DENIED);
}

const MEMBER_SELECT = { id: true, name: true, avatarUrl: true } as const;

/** Thành viên trong phạm vi (đã bỏ Agent, tài khoản hệ thống, tài khoản đã khoá). Người gọi đã kiểm quyền phạm vi. */
async function loadMembers(session: AuthzSession, scope: WorkloadScope): Promise<WorkloadMember[]> {
  const agentIds = [...(await getAgentAssigneeIds())];
  const humanWhere: Prisma.UserWhereInput = {
    accountStatus: { not: "LOCKED" },
    role: { not: "SYSTEM" },
    username: { notIn: [...SYSTEM_USERNAMES] },
    ...(agentIds.length > 0 ? { id: { notIn: agentIds } } : {}),
  };
  let idWhere: Prisma.UserWhereInput = {};
  if (scope === "team") {
    const [departments, employees] = await Promise.all([
      db.hrDepartment.findMany({ select: { id: true, parentId: true, head: { select: { userId: true } } } }),
      db.employee.findMany({
        where: { status: { not: "RESIGNED" }, userId: { not: null }, departmentId: { not: null } },
        select: { userId: true, status: true, departmentId: true },
      }),
    ]);
    const ids = workloadTeamUserIds(
      departments.map((d) => ({ id: d.id, parentId: d.parentId, headUserId: d.head?.userId ?? null })),
      employees.map((e) => ({ ...e, secondaryDepartmentIds: [] })),
      session.user.id,
    );
    if (ids.length === 0) throw new ActionError(MY_WORK_SCOPE_DENIED);
    idWhere = { id: { in: ids } };
  }
  const users = await db.user.findMany({ where: { AND: [humanWhere, idWhere] }, select: MEMBER_SELECT, orderBy: { name: "asc" } });
  return users.map((u) => ({ userId: u.id, name: u.name, avatarUrl: u.avatarUrl ?? null }));
}

const FACT_SELECT = {
  id: true,
  title: true,
  status: true,
  assigneeId: true,
  isPrivate: true,
  deadline: true,
  deadlineAt: true,
  originalDueDate: true,
  updatedAt: true,
  taskNumber: true,
  taskCode: true,
  spaceId: true,
  space: { select: { key: true, name: true } },
  workItemType: { select: { name: true } },
} satisfies Prisma.WorkItemSelect;

type FactRow = Prisma.WorkItemGetPayload<{ select: typeof FACT_SELECT }> & { mark: Date | null };

function chunks<T>(items: readonly T[], size = ID_CHUNK): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** Lịch sử đổi trạng thái (để tính mốc xong — như tab CEO). */
async function statusChanges(ids: readonly string[]): Promise<Map<string, StatusChange[]>> {
  const map = new Map<string, StatusChange[]>();
  for (const part of chunks(ids)) {
    const rows = await db.taskActivity.findMany({
      where: { workItemId: { in: part }, field: "status" },
      select: { workItemId: true, oldValue: true, newValue: true, createdAt: true },
    });
    for (const r of rows) {
      if (!r.newValue) continue;
      const list = map.get(r.workItemId) ?? [];
      list.push({ from: r.oldValue, to: r.newValue, at: r.createdAt });
      map.set(r.workItemId, list);
    }
  }
  return map;
}

/**
 * Tập việc của Workload: việc chính đọc được theo phạm vi, PIC trong `memberIds` (hoặc chỉ `picId`), không Huỷ, không Riêng tư, và (đang
 * mở / Chờ duyệt) hoặc (Hoàn thành có Deadline gốc trong kỳ). Đây chỉ là tập RỘNG — quyết định cuối ở matchesWorkloadMetric.
 */
async function loadFacts(
  session: AuthzSession,
  scope: WorkloadScope,
  assigneeIds: readonly string[],
  period: WorkloadPeriod,
): Promise<{ facts: FactRow[]; capped: boolean }> {
  if (assigneeIds.length === 0) return { facts: [], capped: false };
  const rows = await db.workItem.findMany({
    where: {
      AND: [
        ...workloadItemBaseWhere(session, scope === "company"),
        { assigneeId: { in: [...assigneeIds] } },
        { isPrivate: false },
        {
          OR: [
            { status: { in: [...WORKLOAD_OPEN_STATUSES, "IN_REVIEW"] as WorkItemStatus[] } },
            { status: "DONE" as WorkItemStatus, originalDueDate: { gte: dbDay(period.start), lte: dbDay(period.end) } },
          ],
        },
      ],
    },
    select: FACT_SELECT,
    orderBy: { id: "asc" },
    take: WORKLOAD_CAP + 1,
  });
  const capped = rows.length > WORKLOAD_CAP;
  if (capped) console.warn(`[workload] vượt trần ${WORKLOAD_CAP} việc — chỉ dùng ${WORKLOAD_CAP} dòng đầu`);
  const used = rows.slice(0, WORKLOAD_CAP);
  const doneIds = used.filter((r) => r.status === "DONE").map((r) => r.id);
  const changes = doneIds.length > 0 ? await statusChanges(doneIds) : new Map<string, StatusChange[]>();
  return {
    facts: used.map((r) => ({ ...r, mark: r.status === "DONE" ? completionMark(r.status, changes.get(r.id) ?? [], r.updatedAt) : null })),
    capped,
  };
}

/** Bảng Workload của phạm vi + kỳ (kiểm quyền phạm vi trước). */
export async function loadWorkload(session: AuthzSession, scope: WorkloadScope, period: WorkloadPeriod, now: Date = new Date()): Promise<WorkloadData> {
  await assertWorkloadScope(session, scope);
  const members = await loadMembers(session, scope);
  const memberIds = members.map((m) => m.userId);
  const { facts, capped } = await loadFacts(session, scope, memberIds, period);
  const ctx: WorkloadContext = { members: new Set(memberIds), now, period };
  return { scope, period, today: vnToday(now), rows: summarizeWorkload(members, facts, ctx), capped };
}

function taskRow(r: FactRow, metric: WorkloadMetric, readOnlyOpen: boolean): WorkloadTaskRow {
  const href = !r.spaceId
    ? null
    : readOnlyOpen
      ? allWorkItemHref(r.id)
      : workItemOpenHref({ spaceId: r.spaceId, workItemId: r.id, typeName: r.workItemType?.name ?? null });
  return {
    id: r.id,
    code: itemKey(r) ?? r.id,
    title: r.title,
    status: r.status,
    href,
    deadline: ymdOfDateColumn(r.deadline),
    deadlineTime: dueTimeOf(r.deadlineAt),
    originalDueDate: ymdOfDateColumn(r.originalDueDate),
    late: metric === "onTime" ? !isOnTimeByOriginal(r) : null,
    spaceName: r.space?.name ?? null,
  };
}

/** Danh sách việc của 1 PIC đúng luật 1 số (bấm vào số) — cùng tập việc + cùng hàm lọc với loadWorkload. */
export async function loadWorkloadList(
  session: AuthzSession,
  input: { scope: WorkloadScope; period: WorkloadPeriod; picId: string; metric: WorkloadMetric },
  now: Date = new Date(),
): Promise<WorkloadList> {
  const { scope, period, picId, metric } = input;
  await assertWorkloadScope(session, scope);
  const members = await loadMembers(session, scope);
  const pic = members.find((m) => m.userId === picId);
  if (!pic) throw new ActionError(WORKLOAD_PIC_NOT_IN_SCOPE);
  const { facts, capped } = await loadFacts(session, scope, [picId], period);
  const ctx: WorkloadContext = { members: new Set(members.map((m) => m.userId)), now, period };
  const readOnlyOpen = scope === "company" && !isSystemAdmin(session);
  const tasks = sortWorkloadTasks(workloadTasks(facts, picId, metric, ctx).map((r) => taskRow(r, metric, readOnlyOpen)), metric);
  return { scope, period, metric, pic, tasks, capped };
}

/** Người được chọn không thuộc phạm vi đang xem. */
export const WORKLOAD_PIC_NOT_IN_SCOPE = "Người này không thuộc phạm vi bạn đang xem";
