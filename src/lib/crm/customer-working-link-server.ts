import "server-only";
import { db } from "@/lib/db";
import type { AuthSession } from "@/lib/require-auth";
import { CEO_ROLE_KEYS } from "@/lib/tasks/task-area-model";
import { isCustomerReadOnly } from "@/lib/tasks/work-view-model";
import type { ClientRow } from "@/lib/crm/clients-screen-model";
import {
  canAddWorkingLink,
  canDeleteWorkingLink,
  canEditWorkingLink,
  compareWorkingLinks,
  workingLinkVisibleWhere,
  type CustomerWorkingLinks,
  type WorkingLinkActor,
  type WorkingLinkRow,
} from "@/lib/crm/customer-working-link-model";

// OGS-271 — lớp DB của tab "Working link" (màn Khách hàng). Server-only, KHÔNG "use server". Luật: customer-working-link-model.ts.
//  - Vai người gọi đọc lại từ DB mỗi lượt (đổi vai có hiệu lực ngay). CEO = có vai CEO (v63_ceo…); Admin hệ thống không tự là CEO ở đây.
//  - Dòng Internal bị cắt NGAY trong câu truy vấn (workingLinkVisibleWhere) — không gửi ra trình duyệt rồi mới ẩn.

/** Vai của người gọi cho luật Working link. */
export async function loadWorkingLinkActor(session: AuthSession): Promise<WorkingLinkActor> {
  const userId = session.user.id;
  const scope = session.user.workScope;
  const user = await db.user.findUnique({
    where: { id: userId },
    select: { role: true, roleAssignments: { select: { role: { select: { key: true, isAdmin: true } } } } },
  });
  const roles = user?.roleAssignments.map((a) => a.role) ?? [];
  return {
    userId,
    isCeo: user?.role !== "SYSTEM" && roles.some((r) => CEO_ROLE_KEYS.includes(r.key)),
    isAdmin: user?.role === "ADMIN" || roles.some((r) => r.isAdmin),
    isManager: scope.kind === "limited" && scope.groups.includes("manager"),
    isFinance: isCustomerReadOnly(scope),
  };
}

const LIMIT = 500;

/**
 * Working link của 1 khách. Khách phải nằm trong `rows` (khách người xem thấy — loadClientRows: thành viên space + phạm vi vai). Ngoài
 * phạm vi / đã xoá → null (màn "Không có quyền").
 */
export async function loadCustomerWorkingLinks(session: AuthSession, rows: readonly ClientRow[], customerId: string): Promise<CustomerWorkingLinks | null> {
  const row = rows.find((r) => r.id === customerId);
  if (!row) return null;
  const [actor, customer] = await Promise.all([
    loadWorkingLinkActor(session),
    db.crmCustomer.findUnique({ where: { id: row.id }, select: { id: true, ownerId: true } }),
  ]);
  if (!customer) return null;
  const links = await db.customerWorkingLink.findMany({
    where: { AND: [{ customerId: customer.id }, workingLinkVisibleWhere(actor, customer.ownerId)] },
    select: {
      id: true,
      name: true,
      url: true,
      types: true,
      source: true,
      status: true,
      createdById: true,
      createdAt: true,
      createdBy: { select: { name: true } },
    },
    orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    take: LIMIT + 1,
  });
  const visible = links.slice(0, LIMIT).map(
    (l): WorkingLinkRow => ({
      id: l.id,
      name: l.name,
      url: l.url,
      types: l.types,
      source: l.source,
      status: l.status,
      createdByName: l.createdBy?.name ?? null,
      createdAt: l.createdAt.toISOString(),
      canEdit: canEditWorkingLink(actor, customer.ownerId, l),
      canDelete: canDeleteWorkingLink(actor, customer.ownerId, l),
    }),
  );
  return {
    customer: { id: row.id, name: row.name, code: row.code },
    rows: visible.sort(compareWorkingLinks),
    canAdd: canAddWorkingLink(actor),
    truncated: links.length > LIMIT,
  };
}
