"use server";

import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { requireAuth, type AuthSession } from "@/lib/require-auth";
import { ActionError } from "@/lib/action-error";
import { assertOptionalSpaceMemberUser, loadVisibleWorkItem, WORK_ITEM_NOT_FOUND } from "@/lib/authz";
import { EPIC_TYPE_NAME } from "@/lib/epic-type";
import { parseDateOnly, DATE_ONLY_ERROR } from "@/lib/date-only";
import { loadProjectAccess } from "@/lib/projects/project-access";
import { humanUserWhere } from "@/lib/system-users";
import { displayCode, legacyCode } from "@/lib/work-item-task-code";
import { finishWorkItemCreate, writeWorkItem, type WorkItemCreatePlan } from "@/lib/work-item-create";
import { APP_SETTING_ID } from "@/lib/branding";
import {
  COMPLETION_NOTE_MAX,
  CUSTOMER_ACCEPTOR_MAX,
  OUTPUT_VERSION_MAX,
  FINANCE_SPACE_MISSING,
  MILESTONE_NOT_IN_PROJECT,
  financeTaskBlocker,
  financeTaskDescription,
  financeTaskTitle,
  normalizeMilestoneText,
  normalizeMilestoneUrl,
} from "@/lib/projects/milestone-model";

// Mốc dự án (= Epic của dự án — OGS-66): nhóm "Bàn giao" (ngày chốt thay đổi, người duyệt, phiên bản đầu ra, link bàn giao, ghi chú
// hoàn thành) + "Khách nghiệm thu" (ngày, người xác nhận phía khách, link BBNT) + nút "Tạo việc cho Finance". Luật: milestone-model.ts.
// Quyền (spec mục 8): xem = xem được Epic + dự án; sửa trường / bấm Finance = người SỬA được dự án (loadProjectAccess.canEdit).
// Việc Finance: tạo ở space Finance admin chọn trong Cài đặt (PIC trống); mỗi mốc tối đa 1 việc — khoá dòng Epic trong giao dịch +
// unique "work_item_finance_work_item_uq" (bootstrap.sql): bấm lại / 2 người bấm cùng lúc → mở việc đã có. Việc Finance bị xoá → cột về
// null (FK SetNull) → bấm lại tạo việc mới. Không xuất hoá đơn, không ghi đã thu.

const NO_EDIT = "Bạn không có quyền sửa dự án này";

export interface MilestoneFields {
  changeFreezeDate: string | null;
  approverId: string | null;
  outputVersion: string | null;
  handoverUrl: string | null;
  completionNote: string | null;
  acceptanceDate: string | null;
  customerAcceptor: string | null;
  acceptanceDocUrl: string | null;
}

export interface MilestoneInfo {
  epicId: string;
  spaceId: string | null;
  /** null = Epic không thuộc dự án nào (hoặc không xem được dự án) → không có mục mốc. */
  project: { id: string; name: string } | null;
  canEdit: boolean;
  fields: MilestoneFields;
  approverOptions: { id: string; name: string }[];
  finance: {
    task: { id: string; spaceId: string | null; code: string; title: string } | null;
    /** Lý do nút mờ (null = bấm được). */
    blocker: string | null;
  };
}

const ymd = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

const MILESTONE_SELECT = {
  id: true,
  title: true,
  spaceId: true,
  changeFreezeDate: true,
  approverId: true,
  outputVersion: true,
  handoverUrl: true,
  completionNote: true,
  acceptanceDate: true,
  customerAcceptor: true,
  acceptanceDocUrl: true,
  financeWorkItem: { select: { id: true, title: true, spaceId: true, taskCode: true, taskNumber: true, space: { select: { key: true } } } },
  workItemType: { select: { name: true } },
  projectGroup: { select: { project: { select: { id: true, name: true } } } },
} satisfies Prisma.WorkItemSelect;

async function financeSpaceId(): Promise<string | null> {
  const row = await db.appSetting.findUnique({ where: { id: APP_SETTING_ID }, select: { financeSpaceId: true } });
  return row?.financeSpaceId ?? null;
}

/** Epic xem được + dự án của nó (xem được) + cờ sửa dự án. Không phải Epic → WORK_ITEM_NOT_FOUND. */
async function loadMilestone(session: AuthSession, epicId: unknown) {
  const visible = await loadVisibleWorkItem(session, epicId);
  const row = await db.workItem.findUnique({ where: { id: visible.id }, select: MILESTONE_SELECT });
  if (!row || row.workItemType?.name !== EPIC_TYPE_NAME) throw new ActionError(WORK_ITEM_NOT_FOUND);
  const project = row.projectGroup?.project ?? null;
  let canEdit = false;
  let projectVisible = false;
  if (project) {
    try {
      canEdit = (await loadProjectAccess(session, project.id)).canEdit;
      projectVisible = true;
    } catch (err) {
      if (!(err instanceof ActionError)) throw err;
    }
  }
  return { row, project: projectVisible ? project : null, canEdit };
}

async function approverOptions(spaceId: string | null, currentId: string | null): Promise<{ id: string; name: string }[]> {
  if (!spaceId) return [];
  const members = await db.spaceMember.findMany({
    where: { spaceId, user: { ...humanUserWhere(), locked: false } },
    select: { user: { select: { id: true, name: true } } },
    orderBy: { user: { name: "asc" } },
  });
  const list = members.map((m) => m.user);
  if (currentId && !list.some((u) => u.id === currentId)) {
    const current = await db.user.findUnique({ where: { id: currentId }, select: { id: true, name: true } });
    if (current) list.unshift(current);
  }
  return list;
}

/** Mục mốc của panel Epic: trường bàn giao / nghiệm thu, cờ sửa, trạng thái nút Finance. */
export async function getMilestone(epicId: string): Promise<MilestoneInfo> {
  const session = await requireAuth();
  const { row, project, canEdit } = await loadMilestone(session, epicId);
  const [financeSpace, options] = await Promise.all([financeSpaceId(), approverOptions(row.spaceId, row.approverId)]);
  const fields: MilestoneFields = {
    changeFreezeDate: ymd(row.changeFreezeDate),
    approverId: row.approverId,
    outputVersion: row.outputVersion,
    handoverUrl: row.handoverUrl,
    completionNote: row.completionNote,
    acceptanceDate: ymd(row.acceptanceDate),
    customerAcceptor: row.customerAcceptor,
    acceptanceDocUrl: row.acceptanceDocUrl,
  };
  const task = row.financeWorkItem;
  return {
    epicId: row.id,
    spaceId: row.spaceId,
    project,
    canEdit,
    fields,
    approverOptions: options,
    finance: {
      task: task
        ? { id: task.id, spaceId: task.spaceId, title: task.title, code: displayCode(task, legacyCode(task.space?.key, task.taskNumber)) }
        : null,
      blocker: financeTaskBlocker({ ...fields, inProject: project !== null, financeSpaceId: financeSpace, hasFinanceTask: task !== null }),
    },
  };
}

const FIELD_KEYS = [
  "changeFreezeDate",
  "approverId",
  "outputVersion",
  "handoverUrl",
  "completionNote",
  "acceptanceDate",
  "customerAcceptor",
  "acceptanceDocUrl",
] as const;

function dateField(value: unknown): Date | null {
  if (value === null || value === "") return null;
  const date = parseDateOnly(value);
  if (!date) throw new ActionError(DATE_ONLY_ERROR);
  return date;
}

function unwrap(result: { ok: true; value: string | null } | { ok: false; error: string }): string | null {
  if (!result.ok) throw new ActionError(result.error);
  return result.value;
}

/** Sửa trường bàn giao / nghiệm thu của mốc (chỉ key gửi lên). Người sửa được dự án. */
export async function updateMilestone(epicId: string, patch: Record<string, unknown>): Promise<MilestoneInfo> {
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) throw new ActionError("Dữ liệu không hợp lệ");
  const session = await requireAuth();
  const { row, project, canEdit } = await loadMilestone(session, epicId);
  if (!project) throw new ActionError(MILESTONE_NOT_IN_PROJECT);
  if (!canEdit) throw new ActionError(NO_EDIT);
  const data: Prisma.WorkItemUncheckedUpdateInput = {};
  for (const key of FIELD_KEYS) {
    if (!(key in patch)) continue;
    const value = patch[key];
    switch (key) {
      case "changeFreezeDate":
      case "acceptanceDate":
        data[key] = dateField(value);
        break;
      case "approverId": {
        const id = await assertOptionalSpaceMemberUser(row.spaceId, value === "" ? null : value, "Người duyệt");
        data.approverId = id ?? null;
        break;
      }
      case "outputVersion":
        data.outputVersion = unwrap(normalizeMilestoneText(value, OUTPUT_VERSION_MAX, "Phiên bản đầu ra"));
        break;
      case "completionNote":
        data.completionNote = unwrap(normalizeMilestoneText(value, COMPLETION_NOTE_MAX, "Ghi chú hoàn thành"));
        break;
      case "customerAcceptor":
        data.customerAcceptor = unwrap(normalizeMilestoneText(value, CUSTOMER_ACCEPTOR_MAX, "Người xác nhận phía khách"));
        break;
      case "handoverUrl":
      case "acceptanceDocUrl":
        data[key] = unwrap(normalizeMilestoneUrl(value));
        break;
    }
  }
  if (Object.keys(data).length > 0) await db.workItem.update({ where: { id: row.id }, data });
  if (row.spaceId) revalidatePath(`/spaces/${row.spaceId}/projects/${project.id}`);
  return getMilestone(row.id);
}

const isUniqueViolation = (err: unknown) => err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";

export interface FinanceTaskResult {
  workItemId: string;
  spaceId: string | null;
  /** false = mốc đã có việc Finance → mở việc cũ. */
  created: boolean;
}

/**
 * Nút "Tạo việc cho Finance" của mốc: đã có việc → trả việc đó (mở việc cũ); chưa có → kiểm quyền sửa dự án + đủ 3 trường nghiệm thu +
 * admin đã chọn space Finance, rồi tạo việc ở space Finance và gắn vào mốc trong 1 giao dịch (khoá dòng Epic → 2 lượt bấm cùng lúc chỉ
 * tạo 1 việc, lượt sau nhận việc vừa tạo).
 */
export async function createFinanceTaskForMilestone(epicId: string): Promise<FinanceTaskResult> {
  const session = await requireAuth();
  const { row, project, canEdit } = await loadMilestone(session, epicId);
  if (row.financeWorkItem) return { workItemId: row.financeWorkItem.id, spaceId: row.financeWorkItem.spaceId, created: false };
  if (!project) throw new ActionError(MILESTONE_NOT_IN_PROJECT);
  if (!canEdit) throw new ActionError(NO_EDIT);
  const spaceId = await financeSpaceId();
  const space = spaceId ? await db.space.findUnique({ where: { id: spaceId }, select: { id: true } }) : null;
  if (!space) throw new ActionError(FINANCE_SPACE_MISSING);
  const blocker = financeTaskBlocker({ ...row, inProject: true, financeSpaceId: space.id, hasFinanceTask: false });
  if (blocker) throw new ActionError(blocker);

  const taskType = await db.workItemType.findFirst({ where: { spaceId: space.id, name: "Task" }, select: { id: true } });
  const title = financeTaskTitle(row.title, project.name);
  const description = financeTaskDescription({
    milestoneTitle: row.title,
    milestoneHref: `/spaces/${row.spaceId}/work-items/${row.id}`,
    projectName: project.name,
    acceptanceDate: ymd(row.acceptanceDate) as string,
    customerAcceptor: row.customerAcceptor as string,
    acceptanceDocUrl: row.acceptanceDocUrl as string,
  });
  // Người bấm có thể không ở space Finance → không đi planWorkItemCreate (kiểm quyền tạo ở space đích); quyền đã kiểm ở dự án.
  const plan: WorkItemCreatePlan = {
    session,
    spaceId: space.id,
    title,
    typeName: taskType ? "Task" : null,
    description,
    isDeal: false,
    data: {
      title,
      spaceId: space.id,
      reporterId: session.user.id,
      intake: "ACCEPTED",
      description,
      typeId: taskType?.id ?? null,
      status: "TODO",
      priority: "MEDIUM",
    },
  };

  const existingOf = async () => {
    const fresh = await db.workItem.findUnique({ where: { id: row.id }, select: { financeWorkItem: { select: { id: true, spaceId: true } } } });
    return fresh?.financeWorkItem ?? null;
  };
  let outcome: { item: Awaited<ReturnType<typeof writeWorkItem>> | null; existing: { id: string; spaceId: string | null } | null };
  try {
    outcome = await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 AS ok FROM "work_item" WHERE "id" = ${row.id} FOR UPDATE`;
      const locked = await tx.workItem.findUnique({ where: { id: row.id }, select: { financeWorkItem: { select: { id: true, spaceId: true } } } });
      if (locked?.financeWorkItem) return { item: null, existing: locked.financeWorkItem };
      const item = await writeWorkItem(tx, plan);
      await tx.workItem.update({ where: { id: row.id }, data: { financeWorkItemId: item.id } });
      return { item, existing: null };
    });
  } catch (err) {
    if (!isUniqueViolation(err)) throw err;
    const existing = await existingOf();
    if (!existing) throw err;
    outcome = { item: null, existing };
  }
  if (outcome.existing) return { workItemId: outcome.existing.id, spaceId: outcome.existing.spaceId, created: false };
  const item = outcome.item as NonNullable<typeof outcome.item>;
  await finishWorkItemCreate(plan, item).catch((err) => console.error("[finance-task] finish", err));
  if (row.spaceId) revalidatePath(`/spaces/${row.spaceId}/projects/${project.id}`);
  return { workItemId: item.id, spaceId: item.spaceId, created: true };
}
