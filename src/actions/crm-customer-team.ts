"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { ActionError } from "@/lib/action-error";
import { isId } from "@/lib/ids";
import { loadCustomerAccess } from "@/lib/crm/customer-access";
import { canSetCustomerTeam, WORK_VIEW_MSG } from "@/lib/tasks/work-view-model";

// OGS-174 — Nhóm phụ trách của khách (crm_customer.team_id → bảng teams V6.3 của OGS-166, Anna chốt 19/12 — không phải phòng ban HR).
// Manager / Staff chỉ mở khách gắn nhóm mình (work-view-model.ts customerViewWhere). Chỉ CEO / Admin gắn / đổi nhóm (khách cũ không gắn
// hàng loạt — gắn từng khách). Ghi lịch sử thay đổi của khách (field "teamId", giá trị = tên nhóm).

export interface CustomerTeamOption {
  id: string;
  name: string;
}

/** Danh sách team V6.3 chưa lưu trữ (bảng teams) để CEO / Admin chọn. Người khác → []. */
export async function listCustomerTeamOptions(): Promise<CustomerTeamOption[]> {
  const session = await requireAuth();
  if (!canSetCustomerTeam(session.user.workScope, session.user.role === "SYSTEM")) return [];
  return db.team.findMany({ where: { archivedAt: null }, select: { id: true, name: true }, orderBy: [{ name: "asc" }, { id: "asc" }] });
}

/** Gắn / đổi / bỏ nhóm phụ trách của 1 khách. teamId null = bỏ nhóm. */
export async function setCustomerTeam(customerId: string, teamId: string | null): Promise<void> {
  const session = await requireAuth();
  if (!canSetCustomerTeam(session.user.workScope, session.user.role === "SYSTEM")) throw new ActionError(WORK_VIEW_MSG.customerTeamDenied);
  const access = await loadCustomerAccess(session, customerId);
  const next = teamId === null || teamId === "" ? null : teamId;
  const team = next
    ? isId(next)
      ? await db.team.findFirst({ where: { id: next, archivedAt: null }, select: { id: true, name: true } })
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
