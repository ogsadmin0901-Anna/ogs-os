import "server-only";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { isId } from "@/lib/ids";
import { customerViewWhere } from "@/lib/tasks/work-view-model";
import type { AuthSession } from "@/lib/require-auth";
import { readableProjectWhere } from "@/lib/projects/project-access";
import { withoutSystemUsers } from "@/lib/system-users-server";
import { listAreaSpaces, loadAreaActor } from "@/lib/tasks/create-task-core";
import { AREA_LABEL } from "@/lib/tasks/task-api-model";
import { TASK_AREA_MSG, allowedAreas } from "@/lib/tasks/task-area-model";

// GET /api/v1/lookups (OGS-171): danh mục để chọn khi tạo việc — Không gian theo vai trò (kèm space của từng Không gian), khách (ở space
// Clients người gọi tạo được việc), nhãn theo khách, dự án, dịch vụ, người, team. Lọc theo tham số: client_id → nhãn + dự án của khách;
// space_id → dự án + người của space đó.

const LIST_LIMIT = 2000;

export interface LookupQuery {
  clientId?: string | null;
  spaceId?: string | null;
}

export async function loadTaskLookups(session: AuthSession, query: LookupQuery) {
  const actor = await loadAreaActor(session);
  const areas = allowedAreas(actor);
  const areaSpaces = await Promise.all(areas.map(async (area) => ({ area, spaces: await listAreaSpaces(session, area, actor) })));
  const clientsSpaceIds = areaSpaces.find((a) => a.area === "CLIENTS")?.spaces.map((s) => s.id) ?? [];
  const allSpaceIds = new Set(areaSpaces.flatMap((a) => a.spaces.map((s) => s.id)));

  let customer: { id: string; spaceId: string } | null = null;
  if (query.clientId) {
    customer = isId(query.clientId)
      ? await db.crmCustomer.findFirst({
          where: { AND: [{ id: query.clientId, spaceId: { in: clientsSpaceIds } }, customerViewWhere(session.user.workScope)] },
          select: { id: true, spaceId: true },
        })
      : null;
    if (!customer) throw new ActionError(TASK_AREA_MSG.customerNotFound);
  }
  const spaceId = query.spaceId && allSpaceIds.has(query.spaceId) ? query.spaceId : null;
  if (query.spaceId && !spaceId) throw new ActionError(TASK_AREA_MSG.spaceNotInArea);

  const projectWhere = customer
    ? { spaceId: customer.spaceId, crmCustomerLinks: { some: { customerId: customer.id } } }
    : spaceId
      ? { spaceId }
      : null;

  const [clients, brands, projects, services, members, teams] = await Promise.all([
    db.crmCustomer.findMany({
      // OGS-174: chỉ khách người tạo mở được (Finance: mọi khách; Manager / Staff: khách team mình hoặc mình phụ trách).
      where: { AND: [{ spaceId: { in: clientsSpaceIds } }, customerViewWhere(session.user.workScope)] },
      select: { id: true, name: true, code: true, spaceId: true },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      take: LIST_LIMIT,
    }),
    customer
      ? db.customerBrand.findMany({ where: { customerId: customer.id, archivedAt: null }, select: { id: true, name: true }, orderBy: { name: "asc" } })
      : [],
    projectWhere
      ? db.spaceProject.findMany({
          where: { AND: [await readableProjectWhere(session), projectWhere] },
          select: { id: true, name: true, projectCode: true, spaceId: true },
          orderBy: [{ projectCode: "asc" }, { name: "asc" }],
          take: LIST_LIMIT,
        })
      : [],
    db.crmServiceCategory.findMany({
      where: { spaceId: { in: clientsSpaceIds }, active: true },
      select: { id: true, name: true, spaceId: true },
      orderBy: [{ order: "asc" }, { name: "asc" }],
    }),
    spaceId
      ? db.spaceMember.findMany({
          where: { spaceId, user: { locked: false } },
          select: { user: { select: { id: true, name: true } } },
          orderBy: { user: { name: "asc" } },
        })
      : [],
    db.hrDepartment.findMany({ where: { isActive: true }, select: { id: true, name: true, parentId: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
  ]);
  const people = await withoutSystemUsers(members.map((m) => m.user));

  return {
    areas: areaSpaces.map(({ area, spaces }) => ({
      area,
      label: AREA_LABEL[area],
      spaces: spaces.map((s) => ({ id: s.id, name: s.name, key: s.key, type: s.type })),
    })),
    clients: clients.map((c) => ({ id: c.id, name: c.name, code: c.code, space_id: c.spaceId })),
    brands,
    projects: projects.map((p) => ({ id: p.id, name: p.name, code: p.projectCode, space_id: p.spaceId })),
    services: services.map((s) => ({ id: s.id, name: s.name, space_id: s.spaceId })),
    people: people.map((p) => ({ id: p.id, name: p.name })),
    teams: teams.map((t) => ({ id: t.id, name: t.name, parent_id: t.parentId })),
  };
}
