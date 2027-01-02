import "server-only";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { isId } from "@/lib/ids";
import type { AuthSession } from "@/lib/require-auth";
import { can } from "@/lib/rbac/can";
import { isSystemCeoUser } from "@/lib/data-hub/data-hub-access";
import { canAccessSpace } from "@/lib/authz";
import { customerViewWhere } from "@/lib/tasks/work-view-model";
import {
  BRAND_RELATED_KINDS,
  CLIENT_DELETE_MSG,
  CUSTOMER_RELATED_KINDS,
  brandBlockedMessage,
  ceoPurgePlan,
  clientDeleteAllowed,
  customerBlockedMessage,
  purgeCountsJson,
  relatedItems,
  relatedTotal,
  type BrandRelatedKind,
  type CeoPurgeBlockKind,
  type CeoPurgeCounts,
  type CeoPurgeKind,
  type CeoPurgePlan,
  type CustomerRelatedKind,
  type RelatedCounts,
  type RelatedItem,
} from "@/lib/crm/client-delete-model";

// OGS-322 — Xoá Khách hàng / Nhãn hàng (chỉ CEO V6.3). Server-only, KHÔNG "use server". Luật thuần: client-delete-model.ts.
//  - Mọi hàm xoá gọi assertClientDelete TRƯỚC khi đọc khách / nhãn: không phải CEO V6.3 (Admin, người phụ trách, vai khác, bot / MCP kể cả token
//    của CEO) → ClientDeleteError 403.
//  - Khách / nhãn không có, đã xoá, hoặc ngoài phạm vi xem của người gọi → 404 "Không tìm thấy".
//  - Trong 1 transaction: khoá dòng khách / nhãn (FOR UPDATE — người khác đang thêm báo giá / việc trỏ tới phải chờ), ĐẾM LẠI dữ liệu liên quan,
//    tổng = 0 mới xoá + ghi audit_log (ai, lúc nào, tên + mã, số liệu đếm). Khác 0 → không xoá, trả số lượng từng loại.
//  - Không xoá kéo theo dữ liệu Tài chính: có báo giá / phụ lục / hợp đồng / hoá đơn / khoản chi là chặn, nên không có dòng Tài chính nào bị
//    cascade. Phần còn bị xoá theo khách chỉ là hồ sơ của chính khách (đầu mối, lịch sử đổi thông tin, trường tuỳ chỉnh, Product line).

type Tx = Prisma.TransactionClient;

/** Lỗi xoá có mã HTTP (403 không phải CEO V6.3, 404 không tìm thấy, 409 có dữ liệu liên quan — API) + dữ liệu kèm (`related`). */
export class ClientDeleteError extends ActionError {
  constructor(
    message: string,
    readonly httpStatus: number,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
  }
}

/** Người gọi xoá được Khách / Nhãn không (để ẩn / hiện nút Xoá — máy chủ vẫn kiểm lại ở mỗi lần xoá). */
export async function canDeleteClients(session: AuthSession): Promise<boolean> {
  if (session.user.role === "SYSTEM") return false;
  const [systemCeo, hasDeleteKey] = await Promise.all([isSystemCeoUser(session.user.id), can(session.user.id, "client.delete")]);
  return clientDeleteAllowed({ systemAccount: false, systemCeo, hasDeleteKey });
}

/** Cổng quyền của mọi action / API xoá Khách, Nhãn. */
export async function assertClientDelete(session: AuthSession): Promise<void> {
  if (!(await canDeleteClients(session))) throw new ClientDeleteError(CLIENT_DELETE_MSG.denied, 403);
}

export interface ClientDeleteTarget {
  id: string;
  name: string;
  code: string | null;
}

export type ClientDeleteResult =
  | { status: "deleted"; target: ClientDeleteTarget }
  | { status: "blocked"; target: ClientDeleteTarget; related: RelatedItem[]; message: string };

export interface BrandDeleteResult {
  status: "deleted" | "blocked";
  brand: { id: string; name: string };
  customer: ClientDeleteTarget;
  related: RelatedItem[];
  message: string | null;
}

export interface BulkClientDeleteResult {
  deleted: ClientDeleteTarget[];
  /** Khách không xoá được — kèm lý do (có dữ liệu liên quan / không tìm thấy). */
  skipped: { id: string; name: string; code: string | null; reason: string; related: RelatedItem[] }[];
}

const customerNotFound = () => new ClientDeleteError(CLIENT_DELETE_MSG.customerNotFound, 404);
const brandNotFound = () => new ClientDeleteError(CLIENT_DELETE_MSG.brandNotFound, 404);
const json = (v: unknown) => v as Prisma.InputJsonValue;

/** Khách người gọi xem được (phạm vi theo vai OGS-174 + vào được space của khách — như màn Khách hàng) — không thì 404. */
async function visibleCustomer(session: AuthSession, customerId: unknown): Promise<ClientDeleteTarget & { spaceId: string }> {
  if (!isId(customerId)) throw customerNotFound();
  const customer = await db.crmCustomer.findFirst({
    where: { AND: [{ id: customerId }, customerViewWhere(session.user.workScope)] },
    select: { id: true, name: true, code: true, spaceId: true },
  });
  if (!customer || !(await canAccessSpace(session, customer.spaceId, "read"))) throw customerNotFound();
  return customer;
}

// ---------- Đếm dữ liệu liên quan ----------

async function countBrandRelated(tx: Tx, brandId: string): Promise<RelatedCounts<BrandRelatedKind>> {
  const [workItems, projects, quotes, annexes, budgetPlans, salesTargets, salesTargetUploads, salesActuals, brief, opsToggles] = await Promise.all([
    tx.workItem.count({ where: { brandId } }),
    tx.spaceProject.count({ where: { brandId } }),
    tx.quote.count({ where: { brandId } }),
    tx.annex.count({ where: { brandId } }),
    tx.budgetPlan.count({ where: { brandId } }),
    tx.brandSalesTarget.count({ where: { brandId } }),
    tx.brandSalesTargetUpload.count({ where: { brandId } }),
    tx.brandSalesActual.count({ where: { brandId } }),
    tx.brandBrief.count({ where: { brandId } }),
    tx.brandOpsToggle.count({ where: { brandId } }),
  ]);
  return {
    workItems,
    projects,
    quotes,
    annexes,
    budgetPlans,
    salesTargets: salesTargets + salesTargetUploads,
    salesActuals,
    brief,
    opsToggles,
  };
}

async function countCustomerRelated(tx: Tx, customerId: string): Promise<RelatedCounts<CustomerRelatedKind>> {
  // Dự án của khách: gắn qua bảng nối (OGS-61) hoặc cấp cho 1 Nhãn của khách (OGS-218). Hợp đồng / hoá đơn / khoản chi đi qua dự án.
  const projectWhere: Prisma.SpaceProjectWhereInput = { OR: [{ crmCustomerLinks: { some: { customerId } } }, { brand: { customerId } }] };
  const contractWhere: Prisma.FinContractWhereInput = { OR: [{ project: projectWhere }, { issuedProject: projectWhere }] };
  const brandOf = { brand: { customerId } };
  const [
    brands,
    workItems,
    projects,
    contracts,
    quotes,
    annexes,
    invoices,
    expenses,
    workingLinks,
    salesTargets,
    salesTargetUploads,
    salesActuals,
    creatorBookings,
    videoBookings,
    opsRecords,
    adsCampaigns,
    activities,
    comments,
    insights,
    brief,
    campaigns,
  ] = await Promise.all([
    tx.customerBrand.count({ where: { customerId } }),
    tx.workItem.count({ where: { OR: [{ customerId }, { crmCustomerLinks: { some: { customerId } } }, brandOf] } }),
    tx.spaceProject.count({ where: projectWhere }),
    tx.finContract.count({ where: contractWhere }),
    tx.quote.count({ where: { clientId: customerId } }),
    tx.annex.count({ where: { clientId: customerId } }),
    tx.finInvoice.count({ where: { OR: [{ customerId }, { contract: contractWhere }, { project: projectWhere }] } }),
    tx.finExpense.count({ where: { contract: contractWhere } }),
    tx.customerWorkingLink.count({ where: { customerId } }),
    tx.brandSalesTarget.count({ where: brandOf }),
    tx.brandSalesTargetUpload.count({ where: brandOf }),
    tx.brandSalesActual.count({ where: brandOf }),
    tx.commerceCreatorBooking.count({ where: { customerId } }),
    tx.commerceVideoBooking.count({ where: { customerId } }),
    tx.commerceOpsRecord.count({ where: { customerId } }),
    tx.commerceAdsCampaign.count({ where: { customerId } }),
    tx.customerActivity.count({ where: { customerId } }),
    tx.comment.count({ where: { customerId } }),
    tx.customerInsight.count({ where: { customerId } }),
    tx.crmCustomerBrief.count({ where: { customerId } }),
    tx.crmCampaignContact.count({ where: { customerId } }),
  ]);
  return {
    brands,
    workItems,
    projects,
    contracts,
    quotes,
    annexes,
    invoices,
    expenses,
    workingLinks,
    salesTargets: salesTargets + salesTargetUploads + salesActuals,
    bookings: creatorBookings + videoBookings,
    commerce: opsRecords + adsCampaigns,
    activities,
    comments,
    insights,
    brief,
    campaigns,
  };
}

// ---------- Xoá ----------

/** Khoá dòng + đếm lại + xoá 1 khách trong 1 transaction. Khách vừa bị người khác xoá → 404. */
async function deleteCustomerTx(session: AuthSession, target: ClientDeleteTarget): Promise<ClientDeleteResult> {
  return db.$transaction(
    async (tx) => {
      const locked = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "crm_customer" WHERE "id" = ${target.id} FOR UPDATE`;
      if (locked.length === 0) throw customerNotFound();
      const counts = await countCustomerRelated(tx, target.id);
      const related = relatedItems(CUSTOMER_RELATED_KINDS, counts);
      if (relatedTotal(CUSTOMER_RELATED_KINDS, counts) > 0) {
        return { status: "blocked" as const, target, related, message: customerBlockedMessage(related) };
      }
      await tx.crmCustomer.delete({ where: { id: target.id } });
      await tx.auditLog.create({
        data: {
          actorId: session.user.id,
          action: "crm.customer.delete",
          entityType: "crm_customer",
          entityId: target.id,
          before: json({ name: target.name, code: target.code, counts }),
        },
      });
      return { status: "deleted" as const, target };
    },
    { timeout: 20_000 },
  );
}

/** Xoá 1 khách (CEO V6.3). Có dữ liệu liên quan → không xoá, trả `blocked` + số lượng từng loại. */
export async function deleteCustomerAsCeo(session: AuthSession, customerId: unknown): Promise<ClientDeleteResult & { spaceId: string }> {
  await assertClientDelete(session);
  const customer = await visibleCustomer(session, customerId);
  const result = await deleteCustomerTx(session, customer);
  return { ...result, spaceId: customer.spaceId };
}

/**
 * Xoá nhiều khách (CEO V6.3) — xử lý TỪNG khách (mỗi khách 1 transaction): khách có dữ liệu liên quan / không tìm thấy → bỏ qua kèm lý do,
 * khách còn lại xoá. `spaceId` (tuỳ chọn) = chỉ nhận khách của space này.
 */
export async function deleteCustomersAsCeo(session: AuthSession, ids: readonly string[], spaceId?: string): Promise<BulkClientDeleteResult & { spaceIds: string[] }> {
  await assertClientDelete(session);
  const wanted = [...new Set(ids.filter(isId))];
  const rows = await db.crmCustomer.findMany({
    where: { AND: [{ id: { in: wanted } }, spaceId ? { spaceId } : {}, customerViewWhere(session.user.workScope)] },
    select: { id: true, name: true, code: true, spaceId: true },
  });
  const allowedSpaces = new Set<string>();
  for (const sid of new Set(rows.map((r) => r.spaceId))) if (await canAccessSpace(session, sid, "read")) allowedSpaces.add(sid);
  const byId = new Map(rows.filter((r) => allowedSpaces.has(r.spaceId)).map((r) => [r.id, r]));

  const out: BulkClientDeleteResult & { spaceIds: string[] } = { deleted: [], skipped: [], spaceIds: [] };
  for (const id of wanted) {
    const row = byId.get(id);
    if (!row) {
      out.skipped.push({ id, name: "—", code: null, reason: CLIENT_DELETE_MSG.customerNotFound, related: [] });
      continue;
    }
    const target = { id: row.id, name: row.name, code: row.code };
    try {
      const result = await deleteCustomerTx(session, target);
      if (result.status === "deleted") {
        out.deleted.push(target);
        if (!out.spaceIds.includes(row.spaceId)) out.spaceIds.push(row.spaceId);
      } else {
        out.skipped.push({ ...target, reason: result.message, related: result.related });
      }
    } catch (err) {
      if (!(err instanceof ClientDeleteError) || err.httpStatus !== 404) throw err;
      out.skipped.push({ ...target, reason: CLIENT_DELETE_MSG.customerNotFound, related: [] });
    }
  }
  return out;
}

/** Xoá 1 nhãn (CEO V6.3). Có dữ liệu liên quan → không xoá, trả `blocked` + số lượng từng loại + gợi ý Ẩn nhãn. */
export async function deleteBrandAsCeo(session: AuthSession, brandId: unknown): Promise<BrandDeleteResult & { spaceId: string }> {
  await assertClientDelete(session);
  if (!isId(brandId)) throw brandNotFound();
  const brand = await db.customerBrand.findUnique({ where: { id: brandId }, select: { id: true, name: true, customerId: true } });
  if (!brand) throw brandNotFound();
  const customer = await visibleCustomer(session, brand.customerId).catch((err: unknown) => {
    if (err instanceof ClientDeleteError && err.httpStatus === 404) throw brandNotFound();
    throw err;
  });
  const base = { brand: { id: brand.id, name: brand.name }, customer: { id: customer.id, name: customer.name, code: customer.code }, spaceId: customer.spaceId };
  return db.$transaction(
    async (tx) => {
      const locked = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "customer_brand" WHERE "id" = ${brand.id} FOR UPDATE`;
      if (locked.length === 0) throw brandNotFound();
      const counts = await countBrandRelated(tx, brand.id);
      const related = relatedItems(BRAND_RELATED_KINDS, counts);
      if (relatedTotal(BRAND_RELATED_KINDS, counts) > 0) {
        return { ...base, status: "blocked" as const, related, message: brandBlockedMessage(related) };
      }
      await tx.customerBrand.delete({ where: { id: brand.id } });
      await tx.auditLog.create({
        data: {
          actorId: session.user.id,
          action: "crm.brand.delete",
          entityType: "customer_brand",
          entityId: brand.id,
          before: json({ name: brand.name, customer: { id: customer.id, name: customer.name, code: customer.code }, counts }),
        },
      });
      return { ...base, status: "deleted" as const, related: [], message: null };
    },
    { timeout: 20_000 },
  );
}

/** Số liệu đếm dạng { loại: số } — cho API (JSON gọn). */
export function relatedCountsJson(items: readonly RelatedItem[]): Record<string, number> {
  return Object.fromEntries(items.map((i) => [i.kind, i.count]));
}

// ---------- OGS-444 — CEO xoá hẳn khách kèm dữ liệu phụ ----------
// Chỉ CEO V6.3 (cùng cổng assertClientDelete — người khác / bot / MCP → 403, kể cả gọi thẳng action). Áp cho mọi khách.
//  - Xoá kèm: nhãn (kể cả nhãn đã ẩn) + brief đề xuất / nháp DRAFT của nhãn (xoá dây chuyền theo nhãn), brief khách, lịch sử đổi thông tin,
//    working link, bình luận, hoạt động chăm sóc. Việc mang nhãn của khách: gỡ nhãn + gỡ khỏi khách, việc vẫn giữ.
//  - Chặn: hợp đồng, hoá đơn, lần thu, khoản chi, báo giá, phụ lục, dự án, việc, booking, đầu mối (+ các loại OGS-322 chưa có trong spec).
//  - Xem trước (previewCustomerPurgeAsCeo) chỉ đếm. Xoá thật (purgeCustomerAsCeo): 1 transaction — khoá dòng khách + nhãn, ĐẾM LẠI (dữ liệu
//    có thể đổi sau lúc xem trước), còn mục chặn → không xoá gì; qua → xoá + ghi 1 dòng audit_log (ai, lúc nào, tên + mã, dữ liệu xoá kèm).
//    Lỗi giữa chừng → cả transaction quay lui. audit_log cũ không đụng.

export interface CustomerPurgePreview extends CeoPurgePlan {
  target: ClientDeleteTarget;
}

export type CustomerPurgeResult =
  | { status: "deleted"; target: ClientDeleteTarget; purge: RelatedItem[]; unlinkedTasks: number }
  | ({ status: "blocked" } & CustomerPurgePreview);

async function countCustomerPurge(tx: Tx, customerId: string): Promise<CeoPurgeCounts> {
  const projectWhere: Prisma.SpaceProjectWhereInput = { OR: [{ crmCustomerLinks: { some: { customerId } } }, { brand: { customerId } }] };
  const contractWhere: Prisma.FinContractWhereInput = { OR: [{ project: projectWhere }, { issuedProject: projectWhere }] };
  const invoiceWhere: Prisma.FinInvoiceWhereInput = { OR: [{ customerId }, { contract: contractWhere }, { project: projectWhere }] };
  const brandOf = { brand: { customerId } };
  // Việc của khách = gắn khách (cột cũ hoặc bảng nối) mà KHÔNG mang nhãn của chính khách này; việc mang nhãn của khách → chỉ gỡ nhãn.
  const customerTaskWhere: Prisma.WorkItemWhereInput = {
    AND: [
      { OR: [{ customerId }, { crmCustomerLinks: { some: { customerId } } }] },
      { OR: [{ brandId: null }, { brand: { is: { customerId: { not: customerId } } } }] },
    ],
  };
  const [
    brands,
    customerBrief,
    brandBrief,
    drafts,
    changeLogs,
    workingLinks,
    comments,
    activities,
    contracts,
    invoices,
    payments,
    expenses,
    quotes,
    annexes,
    projects,
    workItems,
    creatorBookings,
    videoBookings,
    contacts,
    budgetPlans,
    salesTargets,
    salesTargetUploads,
    salesActuals,
    opsRecords,
    adsCampaigns,
    insights,
    campaigns,
    opsToggles,
    unlinkedTasks,
  ] = await Promise.all([
    tx.customerBrand.count({ where: { customerId } }),
    tx.crmCustomerBrief.count({ where: { customerId } }),
    tx.brandBrief.count({ where: brandOf }),
    tx.proposalDraftFile.count({ where: { request: { brief: brandOf } } }),
    tx.customerChangeLog.count({ where: { customerId } }),
    tx.customerWorkingLink.count({ where: { customerId } }),
    tx.comment.count({ where: { customerId } }),
    tx.customerActivity.count({ where: { customerId } }),
    tx.finContract.count({ where: contractWhere }),
    tx.finInvoice.count({ where: invoiceWhere }),
    tx.finInvoiceLeg.count({ where: { invoice: invoiceWhere } }),
    tx.finExpense.count({ where: { contract: contractWhere } }),
    tx.quote.count({ where: { OR: [{ clientId: customerId }, brandOf] } }),
    tx.annex.count({ where: { OR: [{ clientId: customerId }, brandOf] } }),
    tx.spaceProject.count({ where: projectWhere }),
    tx.workItem.count({ where: customerTaskWhere }),
    tx.commerceCreatorBooking.count({ where: { customerId } }),
    tx.commerceVideoBooking.count({ where: { customerId } }),
    tx.crmCustomerContact.count({ where: { customerId } }),
    tx.budgetPlan.count({ where: brandOf }),
    tx.brandSalesTarget.count({ where: brandOf }),
    tx.brandSalesTargetUpload.count({ where: brandOf }),
    tx.brandSalesActual.count({ where: brandOf }),
    tx.commerceOpsRecord.count({ where: { customerId } }),
    tx.commerceAdsCampaign.count({ where: { customerId } }),
    tx.customerInsight.count({ where: { customerId } }),
    tx.crmCampaignContact.count({ where: { customerId } }),
    tx.brandOpsToggle.count({ where: brandOf }),
    tx.workItem.count({ where: brandOf }),
  ]);
  const purge: RelatedCounts<CeoPurgeKind> = {
    brands,
    brief: customerBrief + brandBrief,
    drafts,
    changeLogs,
    workingLinks,
    comments,
    activities,
  };
  const block: RelatedCounts<CeoPurgeBlockKind> = {
    contracts,
    invoices,
    payments,
    expenses,
    quotes,
    annexes,
    projects,
    workItems,
    bookings: creatorBookings + videoBookings,
    contacts,
    budgetPlans,
    salesTargets: salesTargets + salesTargetUploads + salesActuals,
    commerce: opsRecords + adsCampaigns,
    insights,
    campaigns,
    opsToggles,
  };
  return { purge, block, unlinkedTasks };
}

/** Xem trước chế độ xoá kèm (CEO V6.3): chỉ đếm, không đổi dữ liệu. */
export async function previewCustomerPurgeAsCeo(session: AuthSession, customerId: unknown): Promise<CustomerPurgePreview & { spaceId: string }> {
  await assertClientDelete(session);
  const customer = await visibleCustomer(session, customerId);
  const counts = await db.$transaction((tx) => countCustomerPurge(tx, customer.id), { timeout: 20_000 });
  return { ...ceoPurgePlan(counts), target: { id: customer.id, name: customer.name, code: customer.code }, spaceId: customer.spaceId };
}

/** Xoá hẳn khách kèm dữ liệu phụ (CEO V6.3). Đếm lại trong transaction; còn mục chặn → không xoá, trả `blocked` + từng loại. */
export async function purgeCustomerAsCeo(session: AuthSession, customerId: unknown): Promise<CustomerPurgeResult & { spaceId: string }> {
  await assertClientDelete(session);
  const customer = await visibleCustomer(session, customerId);
  const target: ClientDeleteTarget = { id: customer.id, name: customer.name, code: customer.code };
  const result = await db.$transaction(
    async (tx): Promise<CustomerPurgeResult> => {
      const locked = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "crm_customer" WHERE "id" = ${target.id} FOR UPDATE`;
      if (locked.length === 0) throw customerNotFound();
      // Khoá nhãn (kể cả nhãn đã ẩn): người khác đang gắn báo giá / dự án vào nhãn phải chờ tới khi xoá xong.
      await tx.$queryRaw`SELECT "id" FROM "customer_brand" WHERE "customer_id" = ${target.id} FOR UPDATE`;
      const plan = ceoPurgePlan(await countCustomerPurge(tx, target.id));
      if (!plan.canDelete) return { status: "blocked", target, ...plan };

      const brands = await tx.customerBrand.findMany({
        where: { customerId: target.id },
        select: { id: true, name: true, archivedAt: true },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      });
      const brandIds = brands.map((b) => b.id);
      const tasks = brandIds.length
        ? await tx.workItem.findMany({ where: { brandId: { in: brandIds } }, select: { id: true }, orderBy: { id: "asc" }, take: 500 })
        : [];
      // Việc mang nhãn: gỡ nhãn (việc đã xoá mềm / Riêng tư của người khác: khoá ngoại tự gỡ khi xoá nhãn). Gắn khách của việc tự gỡ khi xoá khách.
      if (brandIds.length) await tx.workItem.updateMany({ where: { brandId: { in: brandIds } }, data: { brandId: null } });
      // Nhãn → brief đề xuất → yêu cầu soạn → file DRAFT → điểm chấm xoá dây chuyền (Cascade).
      await tx.customerBrand.deleteMany({ where: { customerId: target.id } });
      await tx.customerChangeLog.deleteMany({ where: { customerId: target.id } });
      await tx.customerWorkingLink.deleteMany({ where: { customerId: target.id } });
      await tx.comment.deleteMany({ where: { customerId: target.id } });
      await tx.customerActivity.deleteMany({ where: { customerId: target.id } });
      await tx.crmCustomerBrief.deleteMany({ where: { customerId: target.id } });
      await tx.crmCustomer.delete({ where: { id: target.id } });
      await tx.auditLog.create({
        data: {
          actorId: session.user.id,
          action: "crm.customer.delete",
          entityType: "crm_customer",
          entityId: target.id,
          before: json({
            mode: "ceo_purge",
            ticket: "OGS-444",
            name: target.name,
            code: target.code,
            spaceId: customer.spaceId,
            purged: purgeCountsJson(plan.purge),
            brands: brands.map((b) => ({ id: b.id, name: b.name, archived: b.archivedAt !== null })),
            unlinkedTasks: { count: plan.unlinkedTasks, ids: tasks.map((t) => t.id) },
          }),
        },
      });
      return { status: "deleted", target, purge: plan.purge, unlinkedTasks: plan.unlinkedTasks };
    },
    { timeout: 30_000 },
  );
  return { ...result, spaceId: customer.spaceId };
}
