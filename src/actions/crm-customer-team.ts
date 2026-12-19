"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { ActionError } from "@/lib/action-error";
import { isId } from "@/lib/ids";
import { loadCustomerAccess } from "@/lib/crm/customer-access";
import { canSetCustomerTeam, WORK_VIEW_MSG } from "@/lib/tasks/work-view-model";

// OGS-174 — Nhóm phụ trách của khách (crm_customer.team_id, Anna chốt 16/12 + 19/12). Manager / Staff chỉ mở khách gắn nhóm mình
// (work-view-model.ts customerViewWhere). Chỉ CEO / Admin gắn / đổi nhóm (khách cũ chưa có nhóm sau khi phát hành). Ghi lịch sử thay đổi
// của khách (field "teamId", giá trị = tên nhóm).

export interface CustomerTeamOption {
  id: string;
  name: string;
}

/** Danh sách nhóm (phòng ban đang dùng ở sơ đồ HR) để CEO / Admin chọn. Người khác → []. */
export async function listCustomerTeamOptions(): Promise<CustomerTeamOption[]> {
  const session = await requireAuth();
  if (!canSetCustomerTeam(session.user.workScope, session.user.role === "SYSTEM")) return [];
  return db.hrDepartment.findMany({ where: { isActive: true }, select: { id: true, name: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] });
}

/** Gắn / đổi / bỏ nhóm phụ trách của 1 khách. teamId null = bỏ nhóm. */
export async function setCustomerTeam(customerId: string, teamId: string | null): Promise<void> {
  const session = await requireAuth();
  if (!canSetCustomerTeam(session.user.workScope, session.user.role === "SYSTEM")) throw new ActionError(WORK_VIEW_MSG.customerTeamDenied);
  const access = await loadCustomerAccess(session, customerId);
  const next = teamId === null || teamId === "" ? null : teamId;
  const team = next
    ? isId(next)
      ? await db.hrDepartment.findFirst({ where: { id: next, isActive: true }, select: { id: true, name: true } })
      : null
    : null;
  if (next && !team) throw new ActionError(WORK_VIEW_MSG.customerTeamNotFound);
  const current = await db.crmCustomer.findUnique({ where: { id: access.customer.id }, select: { teamId: true, team: { select: { name: true } } } });
  if ((current?.teamId ?? null) === (team?.id ?? null)) return;
  await db.$transaction([
    db.crmCustomer.update({ where: { id: access.customer.id }, data: { teamId: team?.id ?? null } }),
    db.customerChangeLog.create({
      data: { customerId: access.customer.id, field: "teamId", oldValue: current?.team?.name ?? null, newValue: team?.name ?? null, userId: session.user.id },
    }),
  ]);
  revalidatePath(`/spaces/${access.customer.spaceId}`, "layout");
}
