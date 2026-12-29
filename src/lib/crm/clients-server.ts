import "server-only";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { isId } from "@/lib/ids";
import { allowedSpaceWhere, isSystemAdmin } from "@/lib/authz";
import type { AuthSession } from "@/lib/require-auth";
import { createCustomer, updateCustomer } from "@/actions/crm";
import { assertCustomerCan, CUSTOMER_NOT_FOUND, loadCustomerAccess, loadCustomerPolicy, type CustomerAccess } from "@/lib/crm/customer-access";
import { contactInputSchema } from "@/lib/crm/customer-info-model";
import { CLIENT_INFO_MSG } from "@/lib/crm/clients-info-model";
import { parseInput } from "@/lib/validations/goal";
import { CLIENT_STATUS_MSG, canCreateClient } from "@/lib/crm/client-status-model";
import {
  CLIENT_API_MSG,
  brandDto,
  clientDto,
  contactDto,
  type BrandCreateInput,
  type ClientListQuery,
} from "@/lib/crm/clients-api-model";
import { TASK_AREA_MSG, cleanBrandName, sameBrandName } from "@/lib/tasks/task-area-model";
import { customerViewWhere } from "@/lib/tasks/work-view-model";
import { loadCustomerOverview } from "@/lib/crm/customer-overview";
import { customerOverviewDto } from "@/lib/crm/customer-overview-model";

// OGS-169 — lõi các route /api/v1/clients (đăng nhập bằng phiên web, khung apiV1Route). Server-only, KHÔNG "use server".
//  - Tạo khách: canCreateClient (CEO / Commercial Manager) → createCustomer (src/actions/crm.ts: mã CUS cấp trong transaction, chặn trùng tên,
//    trạng thái mặc định PITCHING, quyền "customer.create" của space). Sửa khách: updateCustomer (quyền sửa hồ sơ hiện có, Finance chỉ đọc,
//    trạng thái qua setCustomerStatus). Cùng đường với màn hình → không có 2 bộ luật.
//  - Xem: luật xem khách hiện có (loadCustomerAccess = customerViewWhere + thành viên space). 3 trường hoá đơn chỉ trả khi có
//    "customer.billing.view".
//  - Bot (enum SYSTEM) chỉ xem.

const CLIENT_INCLUDE = {
  owner: { select: { id: true, name: true } },
  industry: { select: { id: true, name: true } },
  team: { select: { id: true, name: true } },
} satisfies Prisma.CrmCustomerInclude;

const CONTACT_SELECT = {
  id: true,
  fullName: true,
  title: true,
  phone: true,
  email: true,
  type: true,
  isPrimary: true,
  isActive: true,
  createdAt: true,
} satisfies Prisma.CrmCustomerContactSelect;

const BRAND_SELECT = {
  id: true,
  customerId: true,
  name: true,
  industryId: true,
  industry: { select: { id: true, name: true } },
  channels: true,
  picId: true,
  pic: { select: { id: true, name: true } },
  logoUrl: true,
  archivedAt: true,
  createdAt: true,
} satisfies Prisma.CustomerBrandSelect;

const isBot = (session: AuthSession) => session.user.role === "SYSTEM";

/** Ghi (sửa khách, thêm đầu mối): bot chỉ xem. */
function assertNotBot(session: AuthSession): void {
  if (isBot(session)) throw new ActionError(CLIENT_STATUS_MSG.readOnly);
}

/** Tạo khách / nhãn: chỉ CEO (role ceo / v63_ceo hoặc Admin hệ thống) và Commercial Manager (v63_mgr). */
function assertCanCreate(session: AuthSession): void {
  if (!canCreateClient(session.user.workScope, isBot(session))) throw new ActionError(CLIENT_STATUS_MSG.createDenied);
}

/**
 * Sửa khách / thêm đầu mối (OGS-356, bảng quyền mục 8): chỉ CEO và Quản lý kinh doanh — cùng luật với màn hình (assertCanManage của
 * clients-screen.ts). Staff là PIC vẫn có "customer.edit_own" nên phải chặn theo vai ở đây; Tài chính, Nhân sự, bot cũng bị chặn → 403.
 */
function assertCanManage(session: AuthSession): void {
  if (!canCreateClient(session.user.workScope, isBot(session))) throw new ActionError(CLIENT_INFO_MSG.manageDenied);
}

/** Space CRM người gọi xem được (thành viên; Admin hệ thống: mọi space CRM), bỏ loại space bị chặn (OGS-146). */
async function clientsSpaceIds(session: AuthSession): Promise<string[]> {
  const rows = await db.space.findMany({
    where: { AND: [{ type: "CRM" }, isSystemAdmin(session) ? {} : { members: { some: { userId: session.user.id } } }, allowedSpaceWhere(session)] },
    select: { id: true },
    orderBy: { createdAt: "asc" },
  });
  return rows.map((r) => r.id);
}

async function loadClientDto(access: Pick<CustomerAccess, "customer" | "policy">) {
  const row = await db.crmCustomer.findUnique({ where: { id: access.customer.id }, include: CLIENT_INCLUDE });
  if (!row) throw new ActionError(CUSTOMER_NOT_FOUND);
  return clientDto(row, access.policy.has("customer.billing.view"));
}

// ---------- Khách ----------

/** GET /api/v1/clients — khách người gọi xem được, mới tạo trước. */
export async function listClients(session: AuthSession, query: ClientListQuery) {
  const spaceIds = await clientsSpaceIds(session);
  const ids = query.spaceId ? spaceIds.filter((id) => id === query.spaceId) : spaceIds;
  if (ids.length === 0) return [];
  const where: Prisma.CrmCustomerWhereInput = {
    AND: [
      { spaceId: { in: ids } },
      customerViewWhere(session.user.workScope),
      query.status ? { status: query.status } : {},
      query.q
        ? { OR: (["name", "code"] as const).map((field) => ({ [field]: { contains: query.q as string, mode: "insensitive" as const } })) }
        : {},
    ],
  };
  const rows = await db.crmCustomer.findMany({
    where,
    include: CLIENT_INCLUDE,
    orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    take: query.limit,
    skip: query.offset,
  });
  const billing = new Map<string, boolean>();
  for (const spaceId of new Set(rows.map((r) => r.spaceId))) {
    billing.set(spaceId, (await loadCustomerPolicy(session, spaceId))?.has("customer.billing.view") ?? false);
  }
  return rows.map((r) => clientDto(r, billing.get(r.spaceId) ?? false));
}

/** GET /api/v1/clients/:id */
export async function getClient(session: AuthSession, customerId: string) {
  return loadClientDto(await loadCustomerAccess(session, customerId));
}

/**
 * GET /api/v1/clients/:id/overview (OGS-170) — đường mỏng, gọi đúng loader của trang Overview. Khách ngoài phạm vi → 404 như không tồn tại;
 * không có quyền money.collected.view → không có khoá received / outstanding / budget.
 */
export async function getClientOverview(session: AuthSession, customerId: string) {
  return customerOverviewDto(await loadCustomerOverview(session, customerId));
}

/**
 * POST /api/v1/clients — chỉ CEO / Commercial Manager. space_id không gửi: người gọi chỉ ở 1 space CRM thì dùng space đó (mọi khách đã nằm
 * trong space Clients — OGS-131), nhiều space → 422.
 */
export async function createClient(session: AuthSession, input: Record<string, unknown>) {
  assertCanCreate(session);
  const { spaceId: rawSpaceId, ...data } = input;
  let spaceId = typeof rawSpaceId === "string" ? rawSpaceId : null;
  if (!spaceId) {
    const ids = await clientsSpaceIds(session);
    if (ids.length === 0) throw new ActionError(CLIENT_API_MSG.noClientsSpace);
    if (ids.length > 1) throw new ActionError(CLIENT_API_MSG.spaceRequired);
    spaceId = ids[0];
  }
  const created = await createCustomer({ ...(data as Parameters<typeof createCustomer>[0]), spaceId });
  return getClient(session, created.id);
}

/** PATCH /api/v1/clients/:id — chỉ CEO / Quản lý kinh doanh (OGS-356), rồi quyền sửa hồ sơ khách hiện có (bot chỉ xem). */
export async function patchClient(session: AuthSession, customerId: string, input: Record<string, unknown>) {
  assertNotBot(session);
  assertCanManage(session);
  await updateCustomer(customerId, input);
  return getClient(session, customerId);
}

// ---------- Đầu mối ----------

/** GET /api/v1/clients/:id/contacts — chính trước, còn hiệu lực trước, rồi theo ngày tạo. */
export async function listClientContacts(session: AuthSession, customerId: string) {
  const access = await loadCustomerAccess(session, customerId);
  const rows = await db.crmCustomerContact.findMany({
    where: { customerId: access.customer.id },
    select: CONTACT_SELECT,
    orderBy: [{ isPrimary: "desc" }, { isActive: "desc" }, { createdAt: "asc" }],
    take: 500,
  });
  return rows.map(contactDto);
}

/**
 * POST /api/v1/clients/:id/contacts — chỉ CEO / Quản lý kinh doanh (OGS-356) và có quyền sửa khách đó. Đặt làm chính → đầu mối chính cũ tự
 * bỏ chính (như form hồ sơ).
 */
export async function createClientContact(session: AuthSession, customerId: string, input: Record<string, unknown>) {
  assertNotBot(session);
  assertCanManage(session);
  const access = await loadCustomerAccess(session, customerId);
  assertCustomerCan(access, "edit");
  const d = parseInput(contactInputSchema, input);
  const id = access.customer.id;
  try {
    const row = await db.$transaction(async (tx) => {
      const before = (await tx.crmCustomerContact.findFirst({ where: { customerId: id, isPrimary: true }, select: { fullName: true } }))?.fullName ?? null;
      if (d.isPrimary) await tx.crmCustomerContact.updateMany({ where: { customerId: id, isPrimary: true }, data: { isPrimary: false } });
      const created = await tx.crmCustomerContact.create({ data: { ...d, customerId: id }, select: CONTACT_SELECT });
      if (d.isPrimary && before !== created.fullName) {
        await tx.customerChangeLog.create({
          data: { customerId: id, field: "primaryContact", oldValue: before?.slice(0, 1000) ?? null, newValue: created.fullName.slice(0, 1000), userId: session.user.id },
        });
      }
      return created;
    });
    return contactDto(row);
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      throw new ActionError("Đầu mối chính vừa được người khác đổi — tải lại trang rồi thử lại");
    }
    throw err;
  }
}

// ---------- Nhãn ----------

/** GET /api/v1/clients/:id/brands — mọi nhãn (cả nhãn đã ẩn — archived = true), nhãn đang dùng trước. */
export async function listClientBrands(session: AuthSession, customerId: string) {
  const access = await loadCustomerAccess(session, customerId);
  const rows = await db.customerBrand.findMany({
    where: { customerId: access.customer.id },
    select: BRAND_SELECT,
    orderBy: [{ archivedAt: { sort: "desc", nulls: "first" } }, { name: "asc" }],
  });
  return rows.map(brandDto);
}

/**
 * POST /api/v1/clients/:id/brands — chỉ CEO / Commercial Manager, khách phải trong phạm vi xem. Tên không trùng trong 1 khách (kể cả nhãn đã
 * ẩn, không phân biệt hoa thường — cùng kiểm với OGS-171, khoá advisory theo khách) → 409. Ngành thuộc danh mục Ngành của space khách
 * (đang dùng), người phụ trách là thành viên space khách → không thì 422.
 */
export async function createClientBrand(session: AuthSession, customerId: string, input: BrandCreateInput) {
  assertCanCreate(session);
  const access = await loadCustomerAccess(session, customerId);
  const { id, spaceId } = access.customer;
  const cleaned = cleanBrandName(input.name);
  if ("error" in cleaned) throw new ActionError(cleaned.error);
  if (input.industryId) {
    const industry = isId(input.industryId)
      ? await db.crmIndustry.findFirst({ where: { id: input.industryId, spaceId, active: true }, select: { id: true } })
      : null;
    if (!industry) throw new ActionError(CLIENT_API_MSG.industryNotFound);
  }
  if (input.picId) {
    const pic = isId(input.picId)
      ? await db.user.findFirst({
          where: { id: input.picId, locked: false, OR: [{ spaceMembers: { some: { spaceId } } }, { role: "ADMIN" }] },
          select: { id: true },
        })
      : null;
    if (!pic) throw new ActionError(CLIENT_API_MSG.picNotFound);
  }
  const row = await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 AS ok FROM pg_advisory_xact_lock(hashtext(${`customer-brand:${id}`}))`;
    const existing = await tx.customerBrand.findMany({ where: { customerId: id }, select: { name: true } });
    if (existing.some((b) => sameBrandName(b.name, cleaned.name))) throw new ActionError(TASK_AREA_MSG.brandDuplicate);
    return tx.customerBrand.create({
      data: {
        customerId: id,
        name: cleaned.name,
        createdById: session.user.id,
        industryId: input.industryId,
        channels: input.channels,
        picId: input.picId,
        logoUrl: input.logoUrl,
      },
      select: BRAND_SELECT,
    });
  });
  return brandDto(row);
}
