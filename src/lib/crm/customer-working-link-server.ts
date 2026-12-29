import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import type { AuthSession } from "@/lib/require-auth";
import { CEO_ROLE_KEYS } from "@/lib/tasks/task-area-model";
import { isCustomerReadOnly } from "@/lib/tasks/work-view-model";
import { humanUserWhere } from "@/lib/system-users";
import type { ClientRow } from "@/lib/crm/clients-screen-model";
import {
  DEFAULT_WORKING_LINK_COLUMNS,
  canConfigureWorkingLinkColumns,
  compareColumns,
  readOptions,
  type WorkingLinkColumn,
} from "@/lib/crm/customer-working-link-column-model";
import {
  canAddWorkingLink,
  canDeleteWorkingLink,
  canEditWorkingLink,
  canSeeWorkingLink,
  compareWorkingLinks,
  readCell,
  workingLinkVisibleWhere,
  workingLinkVisibleWhereAnyCustomer,
  type CustomerWorkingLinks,
  type WorkingLinkActor,
  type WorkingLinkCell,
  type WorkingLinkRow,
} from "@/lib/crm/customer-working-link-model";
import {
  compareStudioRows,
  matchesStudioQuery,
  studioPage,
  studioTypeOptions,
  type WorkingLinkStudioPage,
  type WorkingLinkStudioQuery,
  type WorkingLinkStudioRow,
} from "@/lib/crm/customer-working-link-studio-model";

// OGS-271 — lớp DB của tab "Working link" (màn Khách hàng). Server-only, KHÔNG "use server". Luật: customer-working-link-model.ts (dòng) +
// customer-working-link-column-model.ts (cột).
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
  const isFinance = isCustomerReadOnly(scope);
  return {
    userId,
    isCeo: user?.role !== "SYSTEM" && roles.some((r) => CEO_ROLE_KEYS.includes(r.key)),
    isAdmin: user?.role === "ADMIN" || roles.some((r) => r.isAdmin),
    isManager: !isFinance && scope.kind === "limited" && scope.groups.includes("manager"),
    isFinance,
  };
}

type Tx = Prisma.TransactionClient | typeof db;

const COLUMN_SELECT = { id: true, key: true, name: true, type: true, position: true, hidden: true, options: true } as const;

/** Cột của bảng (dùng chung mọi khách), đúng thứ tự. DB chưa có cột hệ thống nào (file SQL chưa chạy) → tạo 6 cột mặc định. */
export async function loadWorkingLinkColumns(tx: Tx = db): Promise<WorkingLinkColumn[]> {
  let rows = await tx.customerWorkingLinkColumn.findMany({ select: COLUMN_SELECT });
  if (!rows.some((r) => r.key === "name")) {
    await tx.customerWorkingLinkColumn.createMany({
      data: DEFAULT_WORKING_LINK_COLUMNS.map((c) => ({
        id: c.id,
        key: c.key,
        name: c.name,
        type: c.type,
        position: c.position,
        hidden: c.hidden,
        options: c.options as unknown as Prisma.InputJsonValue,
      })),
      skipDuplicates: true,
    });
    rows = await tx.customerWorkingLinkColumn.findMany({ select: COLUMN_SELECT });
  }
  return rows.map((r) => ({ ...r, options: readOptions(r.options) })).sort(compareColumns);
}

/** JSON `values` của dòng → object (sai dạng → rỗng). */
export const readValues = (raw: unknown): Record<string, unknown> =>
  typeof raw === "object" && raw !== null && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};

const LIMIT = 500;

/**
 * Working link của 1 khách. Khách phải nằm trong `rows` (khách người xem thấy — loadClientRows: thành viên space + phạm vi vai). Ngoài
 * phạm vi / đã xoá → null (màn "Không có quyền").
 */
export async function loadCustomerWorkingLinks(
  session: AuthSession,
  spaceId: string,
  rows: readonly ClientRow[],
  customerId: string,
): Promise<CustomerWorkingLinks | null> {
  const row = rows.find((r) => r.id === customerId);
  if (!row) return null;
  const [actor, customer, columns, members] = await Promise.all([
    loadWorkingLinkActor(session),
    db.crmCustomer.findUnique({ where: { id: row.id }, select: { id: true, ownerId: true } }),
    loadWorkingLinkColumns(),
    db.spaceMember.findMany({
      where: { spaceId, user: humanUserWhere() },
      select: { user: { select: { id: true, name: true } } },
      orderBy: { user: { name: "asc" } },
    }),
  ]);
  if (!customer) return null;
  const links = await db.customerWorkingLink.findMany({
    where: { AND: [{ customerId: customer.id }, workingLinkVisibleWhere(actor, customer.ownerId)] },
    select: {
      id: true,
      name: true,
      url: true,
      values: true,
      internal: true,
      createdById: true,
      createdAt: true,
      createdBy: { select: { name: true } },
    },
    orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    take: LIMIT + 1,
  });
  const valueColumns = columns.filter((c) => c.key !== "name" && c.key !== "url" && c.type !== "CREATED_TIME");
  const visible = links.slice(0, LIMIT).map((l): WorkingLinkRow => {
    const values = readValues(l.values);
    const cells: Record<string, WorkingLinkCell> = {};
    for (const c of valueColumns) {
      const v = readCell(c, values[c.id]);
      if (v !== null) cells[c.id] = v;
    }
    return {
      id: l.id,
      name: l.name,
      url: l.url,
      cells,
      createdByName: l.createdBy?.name ?? null,
      createdAt: l.createdAt.toISOString(),
      canEdit: canEditWorkingLink(actor, customer.ownerId, l),
      canDelete: canDeleteWorkingLink(actor, customer.ownerId, l),
    };
  });
  // Người đang được gắn ở cột Person mà không còn là thành viên space → vẫn hiện tên.
  const people = members.map((m) => m.user);
  const known = new Set(people.map((p) => p.id));
  const personColumns = columns.filter((c) => c.type === "PERSON");
  const missing = new Set<string>();
  for (const r of visible) for (const c of personColumns) for (const id of (r.cells[c.id] as string[] | undefined) ?? []) if (!known.has(id)) missing.add(id);
  if (missing.size > 0) {
    const extra = await db.user.findMany({ where: { id: { in: [...missing] } }, select: { id: true, name: true } });
    people.push(...extra);
  }
  return {
    customer: { id: row.id, name: row.name, code: row.code },
    columns,
    rows: visible.sort(compareWorkingLinks),
    people,
    canAdd: canAddWorkingLink(actor),
    canConfigure: canConfigureWorkingLinkColumns(actor),
    truncated: links.length > LIMIT,
  };
}

/**
 * OGS-359 — 1 trang bảng Working link của Client Studio V3: khách `customerId` (phải nằm trong `rows`) hoặc Tất cả khách trong `rows`
 * (rows = khách người xem thấy — loadClientRows). Ngoài phạm vi → null.
 *  - Dòng Internal cắt NGAY trong câu truy vấn theo PIC của từng khách (workingLinkVisibleWhereAnyCustomer), rồi kiểm lại từng dòng bằng
 *    canSeeWorkingLink (cùng luật với Thêm / Sửa / Xoá).
 *  - Tìm / lọc Type, Source, Status + phân trang ở máy chủ trên MỌI dòng xem được (không giới hạn 500 — không âm thầm cắt dòng).
 */
export async function loadWorkingLinkStudio(
  session: AuthSession,
  spaceId: string,
  rows: readonly ClientRow[],
  input: { customerId: string | null; query: WorkingLinkStudioQuery; cursor: string | null; take: number },
): Promise<WorkingLinkStudioPage | null> {
  const scoped = input.customerId ? rows.filter((r) => r.id === input.customerId) : [...rows];
  if (input.customerId && scoped.length === 0) return null;
  const [actor, columns, members] = await Promise.all([
    loadWorkingLinkActor(session),
    loadWorkingLinkColumns(),
    db.spaceMember.findMany({
      where: { spaceId, user: humanUserWhere() },
      select: { user: { select: { id: true, name: true } } },
      orderBy: { user: { name: "asc" } },
    }),
  ]);
  const customers = new Map(scoped.map((r) => [r.id, r]));
  const links =
    customers.size === 0
      ? []
      : await db.customerWorkingLink.findMany({
          where: { AND: [{ customerId: { in: [...customers.keys()] } }, workingLinkVisibleWhereAnyCustomer(actor)] },
          select: {
            id: true,
            customerId: true,
            name: true,
            url: true,
            values: true,
            internal: true,
            createdById: true,
            createdAt: true,
            createdBy: { select: { name: true } },
            customer: { select: { ownerId: true } },
          },
          orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        });
  const valueColumns = columns.filter((c) => c.key !== "name" && c.key !== "url" && c.type !== "CREATED_TIME");
  const visible: WorkingLinkStudioRow[] = [];
  for (const l of links) {
    const customer = customers.get(l.customerId);
    const ownerId = l.customer.ownerId;
    if (!customer || !canSeeWorkingLink(actor, ownerId, l)) continue;
    const values = readValues(l.values);
    const cells: Record<string, WorkingLinkCell> = {};
    for (const c of valueColumns) {
      const v = readCell(c, values[c.id]);
      if (v !== null) cells[c.id] = v;
    }
    visible.push({
      id: l.id,
      name: l.name,
      url: l.url,
      cells,
      createdByName: l.createdBy?.name ?? null,
      createdAt: l.createdAt.toISOString(),
      canEdit: canEditWorkingLink(actor, ownerId, l),
      canDelete: canDeleteWorkingLink(actor, ownerId, l),
      customerId: customer.id,
      customerName: customer.name,
      internal: l.internal,
    });
  }
  visible.sort(compareStudioRows);
  const matched = visible.filter((r) => matchesStudioQuery(r, input.query, columns));
  const page = studioPage(matched, input.cursor, input.take);
  // Người đang được gắn ở cột Person mà không còn là thành viên space → vẫn hiện tên.
  const people = members.map((m) => m.user);
  const known = new Set(people.map((p) => p.id));
  const personColumns = columns.filter((c) => c.type === "PERSON");
  const missing = new Set<string>();
  for (const r of page.rows) for (const c of personColumns) for (const id of (r.cells[c.id] as string[] | undefined) ?? []) if (!known.has(id)) missing.add(id);
  if (missing.size > 0) {
    const extra = await db.user.findMany({ where: { id: { in: [...missing] } }, select: { id: true, name: true } });
    people.push(...extra);
  }
  return {
    columns,
    rows: page.rows,
    people,
    canAdd: canAddWorkingLink(actor),
    canConfigure: canConfigureWorkingLinkColumns(actor),
    truncated: false,
    total: visible.length,
    matched: matched.length,
    nextCursor: page.nextCursor,
    typeOptions: studioTypeOptions(visible, columns),
  };
}
