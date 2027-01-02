import "server-only";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { canAccessSpace, readableWorkItemWhere } from "@/lib/authz";
import { loadCustomerAccess } from "@/lib/crm/customer-access";
import { CLIENT_STATUS_MSG, canCreateClient } from "@/lib/crm/client-status-model";
import type { AuthSession } from "@/lib/require-auth";
import { getUserGrants } from "@/lib/rbac/can";
import { hasPermission } from "@/lib/rbac/permission-model";
import { SPACE_FORBIDDEN } from "@/lib/space-decision";
import { customerViewWhere } from "@/lib/tasks/work-view-model";
import { EPIC_TYPE_NAME } from "@/lib/epic-type";
import { CUSTOMER_CODE_KEY, formatCode } from "@/lib/crm/codes";
import { ensureCustomerCatalogs } from "@/lib/crm/customer-catalogs-db";
import { humanUserWhere } from "@/lib/system-users";
import { visibleWorkWhere } from "@/lib/projects/plan-visibility";
import { readableProjectIds, readableProjectWhere } from "@/lib/projects/project-access";
import { EMPTY_CLIENT_LIST_STATS, buildClientListStats } from "@/lib/crm/clients-list-stats-model";
import { acceptanceSummary } from "@/lib/projects/client-project-model";
import { vnToday } from "@/lib/calendar-time";
import { loadCustomerInvoiceMoney, loadProjectMoney } from "@/lib/crm/customer-money";
import { totalCustomerInvoiceMoney } from "@/lib/crm/customer-invoice-money-model";
import { brandProjectIds } from "@/lib/crm/customer-overview";
import { MONEY_COLLECTED_PERMISSION, projectContractStatus } from "@/lib/crm/customer-overview-model";
import { clientsViewerOf, compareClientRows, type ClientListRow, type ClientRow, type ClientsViewer, type SelectedClient } from "@/lib/crm/clients-screen-model";
import { buildClientsOverview, clientFinance, type ClientFinance, type ClientsOverview } from "@/lib/crm/clients-overview-model";
import { uniqueProjectOwners } from "@/lib/crm/clients-list-model";

// OGS-247 — lớp máy chủ của màn Khách hàng V6.3 (6 tab ở cấp trang Clients). Server-only, KHÔNG "use server".
//  - Phạm vi khách: thành viên space (canAccessSpace "read") + customerViewWhere (OGS-174): CEO / Finance mọi khách, Manager / Staff khách
//    đội mình hoặc mình phụ trách, People không khách nào. Khách ngoài phạm vi = như không tồn tại (không lộ tên / số lượng).
//  - Tiền: Đã thu / Còn phải thu chỉ khi có quyền money.collected.view — cắt ở buildClientsOverview (không trả khoá), kể cả dòng Tổng cộng.

/** Vai + quyền của người xem trên màn Khách hàng (đọc lại mỗi lượt — đổi vai có hiệu lực ngay). */
export async function loadClientsViewer(session: AuthSession): Promise<ClientsViewer> {
  const [grants, user] = await Promise.all([
    getUserGrants(session.user.id),
    // OGS-398: key role được gán — khối Tài chính khách hàng xét vai thật CEO / Tài chính (canSeeClientFinance), không xét quyền / Admin.
    db.user.findUnique({ where: { id: session.user.id }, select: { roleAssignments: { select: { role: { select: { key: true } } } } } }),
  ]);
  return clientsViewerOf({
    scope: session.user.workScope,
    isBot: session.user.role === "SYSTEM",
    canSeeMoney: hasPermission(grants, MONEY_COLLECTED_PERMISSION),
    v63Role: grants.v63Roles ?? [],
    roleKeys: user?.roleAssignments.map((a) => a.role.key) ?? [],
  });
}

/** Route /api/upload-brand-logo: chỉ CEO / Commercial Manager, khách cha trong phạm vi xem. Trả id khách đã kiểm. */
export async function assertCanAddBrandLogo(session: AuthSession, customerId: string): Promise<string> {
  if (!canCreateClient(session.user.workScope, session.user.role === "SYSTEM")) throw new ActionError(CLIENT_STATUS_MSG.createDenied);
  return (await loadCustomerAccess(session, customerId)).customer.id;
}

async function assertClientsSpace(session: AuthSession, spaceId: string): Promise<void> {
  if (!(await canAccessSpace(session, spaceId, "read"))) throw new ActionError(SPACE_FORBIDDEN);
}

// ---------- Tab Danh sách + ô chọn Khách hàng ----------

/** Khách người xem thấy trong space, xếp theo mã CUS tăng dần. */
export async function loadClientRows(session: AuthSession, spaceId: string): Promise<ClientRow[]> {
  await assertClientsSpace(session, spaceId);
  const rows = await db.crmCustomer.findMany({
    where: { AND: [{ spaceId }, customerViewWhere(session.user.workScope)] },
    select: {
      id: true,
      name: true,
      code: true,
      status: true,
      owner: { select: { id: true, name: true } },
      brands: { where: { archivedAt: null }, select: { id: true }, orderBy: [{ name: "asc" }, { id: "asc" }], take: 1 },
    },
  });
  return rows
    .map((r) => ({ id: r.id, name: r.name, code: r.code, status: r.status, pic: r.owner, firstBrandId: r.brands[0]?.id ?? null }))
    .sort(compareClientRows);
}

/**
 * OGS-299 — dòng tab Danh sách: `rows` (đã trong phạm vi người xem) + Ngành / Số nhãn / Số dự án đang chạy cho cột thêm của máy tính.
 * Chỉ đọc; 3 truy vấn gộp cho cả danh sách (không truy vấn từng khách). Dự án chỉ đếm cái người xem mở được (như tab Tổng quan).
 */
export async function loadClientListRows(session: AuthSession, rows: readonly ClientRow[]): Promise<ClientListRow[]> {
  const customerIds = rows.map((r) => r.id);
  if (customerIds.length === 0) return [];
  const [brands, links] = await Promise.all([
    db.customerBrand.findMany({
      where: { customerId: { in: customerIds }, archivedAt: null },
      select: { customerId: true, name: true, industry: { select: { name: true } } },
    }),
    readableProjectWhere(session).then((readable) =>
      db.crmCustomerProject.findMany({
        where: { customerId: { in: customerIds }, project: readable },
        select: { customerId: true, projectId: true, project: { select: { contractStatus: true } } },
      }),
    ),
  ]);
  const noStatus = [...new Set(links.filter((l) => !l.project.contractStatus).map((l) => l.projectId))];
  const contracts =
    noStatus.length === 0
      ? []
      : await db.finContract.findMany({
          where: { projectId: { in: noStatus }, kind: "CONTRACT" },
          select: { id: true, kind: true, status: true, signedDate: true, createdAt: true, projectId: true },
        });
  const stats = buildClientListStats({
    brands: brands.map((b) => ({ customerId: b.customerId, industry: b.industry?.name ?? null, name: b.name })),
    links: links.map((l) => ({ customerId: l.customerId, projectId: l.projectId, contractStatus: l.project.contractStatus })),
    contracts: contracts.flatMap((c) =>
      c.projectId ? [{ id: c.id, kind: c.kind, status: c.status, signedDate: ymd(c.signedDate), createdAt: c.createdAt.toISOString(), projectId: c.projectId }] : [],
    ),
  });
  return rows.map((r) => ({ ...r, ...(stats.get(r.id) ?? EMPTY_CLIENT_LIST_STATS) }));
}

// ---------- Tab Danh sách V3: khối "Tổng quan danh mục" (OGS-357) ----------

/**
 * Giá trị HĐ / Đã thu / Còn phải thu của mọi khách trong phạm vi đang xem (`rows` — đã lọc theo vai + ô Phạm vi). CHỈ gọi khi
 * canSeePortfolioMoney (CEO / Tài chính có quyền tiền) — Quản lý kinh doanh / Staff: trang không gọi, không có số nào gửi xuống trình duyệt.
 * Cùng cách tính với Client 360 (OGS-358): dự án đang chạy người xem mở được (buildClientsOverview) → clientFinance. Mỗi PRJ 1 lần dù gắn
 * nhiều khách / nhiều nhãn (uniqueProjectOwners); Giá trị HĐ = HĐ + phụ lục, bỏ HĐ hủy (contractValueOf).
 * OGS-447: Đã thu / Còn phải thu theo mọi hóa đơn của các khách đang xem (loadCustomerInvoiceMoney — mỗi hóa đơn 1 lần), như Client 360.
 */
export async function loadPortfolioFinance(session: AuthSession, rows: readonly ClientRow[]): Promise<ClientFinance> {
  const customerIds = rows.map((r) => r.id);
  if (customerIds.length === 0) return clientFinance(0, {});
  const links = await db.crmCustomerProject.findMany({
    where: { customerId: { in: customerIds } },
    select: { customerId: true, project: { select: { id: true, spaceId: true, projectCode: true, name: true, contractStatus: true } } },
    orderBy: [{ createdAt: "asc" }, { projectId: "asc" }],
  });
  const owners = uniqueProjectOwners(links.map((l) => ({ customerId: l.customerId, projectId: l.project.id })));
  const projects = [...new Map(links.map((l) => [l.project.id, l.project])).values()];
  const projectIds = projects.map((p) => p.id);
  const [money, readable, invoiceMoney] = await Promise.all([
    loadProjectMoney(projectIds),
    readableProjectIds(session, projectIds),
    loadCustomerInvoiceMoney(customerIds),
  ]);
  const overview = buildClientsOverview({
    customers: rows.map((r) => ({ id: r.id, name: r.name })),
    brands: [],
    canSeeMoney: true,
    today: vnToday(),
    projects: projects.map((p) => {
      const m = money.get(p.id);
      return {
        id: p.id,
        spaceId: p.spaceId,
        code: p.projectCode,
        name: p.name,
        customerId: owners.get(p.id)!,
        brandName: null,
        services: [],
        startDate: null,
        contractStatus: p.contractStatus ?? projectContractStatus(m?.contracts ?? []),
        canOpen: readable.has(p.id),
        contracts: m?.contracts ?? [],
        received: m?.received ?? 0,
        outstanding: m?.outstanding ?? 0,
        depositReceived: m?.depositReceived ?? 0,
        collectionReceived: m?.collectionReceived ?? 0,
        acceptance: [],
      };
    }),
  });
  return clientFinance(overview.totals.contractValue, totalCustomerInvoiceMoney(invoiceMoney.values()));
}

// ---------- Tab Tổng quan ----------

export type ClientsOverviewResult =
  | { kind: "ok"; selected: SelectedClient | null; overview: ClientsOverview }
  /** ?customer= không có / ngoài phạm vi: màn "Không có quyền", không lộ gì của khách. */
  | { kind: "forbidden" };

const ymd = (d: Date | null): string | null => (d ? d.toISOString().slice(0, 10) : null);

/**
 * Số liệu tab Tổng quan cho 1 khách (`customerId`) hoặc mọi khách trong phạm vi (`null`). `rows` = danh sách khách người xem thấy (đã nạp cho
 * ô chọn Khách hàng) — dùng làm phạm vi luôn, không truy vấn lại.
 */
export async function loadClientsOverview(
  session: AuthSession,
  rows: readonly ClientRow[],
  customerId: string | null,
  canSeeMoney: boolean,
): Promise<ClientsOverviewResult> {
  const selectedRow = customerId ? rows.find((r) => r.id === customerId) : null;
  if (customerId && !selectedRow) return { kind: "forbidden" };
  const customers = selectedRow ? [selectedRow] : rows;
  const customerIds = customers.map((c) => c.id);
  const [links, brands] = await Promise.all([
    db.crmCustomerProject.findMany({
      where: { customerId: { in: customerIds } },
      select: {
        customerId: true,
        project: {
          select: {
            id: true,
            spaceId: true,
            projectCode: true,
            name: true,
            startDate: true,
            contractStatus: true,
            brandId: true,
            brand: { select: { name: true } },
            serviceCategory: { select: { name: true } },
            services: { select: { service: { select: { name: true } } }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
          },
        },
      },
      orderBy: [{ createdAt: "asc" }, { projectId: "asc" }],
    }),
    db.customerBrand.findMany({
      where: { customerId: { in: customerIds }, archivedAt: null },
      select: { id: true, customerId: true, name: true, channels: true, industry: { select: { name: true } } },
    }),
  ]);
  // 1 dự án gắn nhiều khách đang xem → tính 1 lần, theo khách gắn đầu tiên.
  const projectCustomer = new Map<string, string>();
  const projects = links.flatMap((l) => {
    if (projectCustomer.has(l.project.id)) return [];
    projectCustomer.set(l.project.id, l.customerId);
    return [l.project];
  });
  const projectIds = projects.map((p) => p.id);
  const brandIds = brands.map((b) => b.id);
  const [money, readable, byBrand, epics] = await Promise.all([
    loadProjectMoney(projectIds),
    readableProjectIds(session, projectIds),
    brandProjectIds(brandIds, projectIds),
    projectIds.length === 0
      ? Promise.resolve([])
      : db.workItem.findMany({
          where: {
            AND: [readableWorkItemWhere(session), visibleWorkWhere(), { projectGroup: { projectId: { in: projectIds } } }, { workItemType: { name: EPIC_TYPE_NAME } }],
          },
          select: { deliveryDate: true, acceptanceDate: true, acceptanceDocUrl: true, projectGroup: { select: { projectId: true } } },
        }),
  ]);
  // OGS-218: dự án lưu Nhãn (space_project.brand_id) — cộng thêm vào cách gán theo việc gắn nhãn của OGS-170.
  for (const p of projects) {
    if (p.brandId && brandIds.includes(p.brandId)) byBrand.set(p.brandId, (byBrand.get(p.brandId) ?? new Set<string>()).add(p.id));
  }
  const brandNameOfProject = new Map<string, string>();
  for (const b of brands) for (const pid of byBrand.get(b.id) ?? []) if (!brandNameOfProject.has(pid)) brandNameOfProject.set(pid, b.name);
  const milestones = new Map<string, { deliveryDate: string | null; acceptanceDate: string | null; acceptanceDocUrl: string | null }[]>();
  for (const e of epics) {
    const pid = e.projectGroup?.projectId;
    if (!pid) continue;
    const list = milestones.get(pid) ?? [];
    list.push({ deliveryDate: ymd(e.deliveryDate), acceptanceDate: ymd(e.acceptanceDate), acceptanceDocUrl: e.acceptanceDocUrl });
    milestones.set(pid, list);
  }
  const overview = buildClientsOverview({
    customers: customers.map((c) => ({ id: c.id, name: c.name })),
    canSeeMoney,
    today: vnToday(),
    brands: brands.map((b) => ({
      id: b.id,
      customerId: b.customerId,
      name: b.name,
      industry: b.industry?.name ?? null,
      channels: b.channels,
      projectIds: [...(byBrand.get(b.id) ?? [])],
    })),
    projects: projects.map((p) => {
      const m = money.get(p.id);
      const services = p.services.map((s) => s.service.name);
      return {
        id: p.id,
        spaceId: p.spaceId,
        code: p.projectCode,
        name: p.name,
        customerId: projectCustomer.get(p.id)!,
        brandName: p.brand?.name ?? brandNameOfProject.get(p.id) ?? null,
        services: services.length > 0 ? services : p.serviceCategory ? [p.serviceCategory.name] : [],
        startDate: ymd(p.startDate),
        contractStatus: p.contractStatus ?? projectContractStatus(m?.contracts ?? []),
        canOpen: readable.has(p.id),
        contracts: m?.contracts ?? [],
        received: m?.received ?? 0,
        outstanding: m?.outstanding ?? 0,
        depositReceived: m?.depositReceived ?? 0,
        collectionReceived: m?.collectionReceived ?? 0,
        acceptance: acceptanceSummary(milestones.get(p.id) ?? []),
      };
    }),
  });
  const selected = selectedRow
    ? { id: selectedRow.id, name: selectedRow.name, code: selectedRow.code, status: selectedRow.status, picName: selectedRow.pic?.name ?? null }
    : null;
  return { kind: "ok", selected, overview };
}

// ---------- Màn Tạo khách hàng (W24) / Tạo Nhãn hàng (W19) ----------

export interface ClientsFormLookups {
  /** Người chọn được ở ô PIC: thành viên space Clients (không gồm tài khoản hệ thống / bot). */
  people: { id: string; name: string }[];
  /** Danh mục Ngành đang dùng của space (Cài đặt → Ngành) — cùng danh mục khách và nhãn. */
  industries: { id: string; name: string }[];
}

/** Ô chọn của 2 form tạo. Danh mục Ngành trống (space mới) → nạp danh mục mặc định như form khách cũ. */
export async function loadClientsFormLookups(session: AuthSession, spaceId: string): Promise<ClientsFormLookups> {
  await assertClientsSpace(session, spaceId);
  await ensureCustomerCatalogs(spaceId);
  const [members, industries] = await Promise.all([
    db.spaceMember.findMany({
      where: { spaceId, user: humanUserWhere() },
      select: { user: { select: { id: true, name: true } } },
      orderBy: { user: { name: "asc" } },
    }),
    db.crmIndustry.findMany({ where: { spaceId, active: true }, select: { id: true, name: true }, orderBy: [{ order: "asc" }, { name: "asc" }] }),
  ]);
  return { people: members.map((m) => m.user), industries };
}

/** Mã CUS OS sẽ cấp cho khách kế tiếp (chỉ xem trước — không tăng bộ đếm; mã thật cấp lúc lưu, có thể khác nếu người khác lưu trước). */
export async function previewNextCustomerCode(spaceId: string): Promise<string> {
  const key = CUSTOMER_CODE_KEY;
  const pattern = `^${key}[0-9]+$`;
  const [counter, rows] = await Promise.all([
    db.crmCodeCounter.findUnique({ where: { spaceId_key: { spaceId, key } }, select: { value: true } }),
    db.$queryRaw<{ max: number | null }[]>`
      SELECT MAX(CAST(substr("code", ${key.length + 1}::int) AS BIGINT))::int AS "max"
      FROM "crm_customer" WHERE "spaceId" = ${spaceId} AND "code" ~ ${pattern}`,
  ]);
  return formatCode(key, Math.max(counter?.value ?? 0, Number(rows[0]?.max ?? 0)) + 1);
}
