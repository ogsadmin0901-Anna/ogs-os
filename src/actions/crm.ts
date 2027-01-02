"use server";

import { canSetCustomerTeam, customerViewWhere, newCustomerTeamId, WORK_VIEW_MSG, workViewWhere, type WorkViewScope } from "@/lib/tasks/work-view-model";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireAuth, type AuthSession } from "@/lib/require-auth";
import { ActionError } from "@/lib/action-error";
import { isId } from "@/lib/ids";
import { assertId, assertOptionalSameSpaceFk, assertSpaceAccess, assertSpaceMemberUser, canAccessSpace, isSystemAdmin, securityLevelWhere } from "@/lib/authz";
import {
  assertCustomerCan,
  assertCustomerOwnerChange,
  CUSTOMER_NOT_FOUND,
  loadCustomerAccess,
  loadCustomerPolicy,
} from "@/lib/crm/customer-access";
import { defaultCustomerOwner } from "@/lib/crm/customer-permissions";
import { nextCustomerCode } from "@/lib/crm/codes";
import { changeCustomerCodeWith } from "@/lib/crm/customer-code-change";
import { prismaCustomerCodeStore } from "@/lib/crm/customer-code-db";
import { CUSTOMER_CODE_ADMIN_ONLY } from "@/lib/crm/customer-code-model";
import { duplicateNameMessage, nameKeyChanged, normalizeCustomerName } from "@/lib/crm/customer-name";
import { findCustomerNameConflict, lockCustomerNames } from "@/lib/crm/customer-name-db";
import { ensureCustomerCatalogs } from "@/lib/crm/customer-catalogs-db";
import { CATALOG_LABELS, CUSTOMER_INDUSTRY_FIELD, type CustomerCatalogKind } from "@/lib/crm/customer-catalog-model";
import {
  BILLING_OMIT,
  CUSTOMER_INFO_TEXT_FIELDS,
  CUSTOMER_PARTNER_FIELD,
  contactInputSchema,
  customerInfoSchema,
  newCustomerPrimaryContactInput,
  type NewCustomerPrimaryContact,
  pickCustomerInfoPatch,
  stripBillingFields,
} from "@/lib/crm/customer-info-model";
import { planCustomerStatus, setCustomerStatus } from "@/lib/crm/customer-status-db";
import { isStatusCeo } from "@/lib/crm/client-status-model";
import type { CreateCustomerHooks } from "@/lib/crm/customer-create-hooks";
import { resolveCustomerCreateSpaceId } from "@/lib/crm/clients-space-server";
import { canonicalDealStage, stagePhaseError } from "@/lib/crm/deal-model";
import { parseInput } from "@/lib/validations/goal";
import { BULK_CLIENT_DELETE_MAX } from "@/lib/crm/client-delete-model";
import {
  deleteCustomerAsCeo,
  deleteCustomersAsCeo,
  previewCustomerPurgeAsCeo,
  purgeCustomerAsCeo,
  type BulkClientDeleteResult,
  type ClientDeleteResult,
  type CustomerPurgePreview,
  type CustomerPurgeResult,
} from "@/lib/crm/client-delete-server";
import { asLogValue, CUSTOMER_FIELDS, customerCreateSchema, customerExtrasSchema, customerPatchSchema, toCustomerPatch } from "@/lib/crm/customer-patch";
import {
  CUSTOMER_GROUP_FIELD,
  GROUP_NOT_FOUND,
  PRODUCT_LINE_NOT_FOUND,
  PRODUCT_LINES_FIELD,
  namesLogValue,
  sameIdSet,
  uniqueIds,
} from "@/lib/crm/customer-group-model";

// Quyền (docs/AUTHZ.md, docs/SPACE-ROLES.md): pipeline stage = "pipeline.manage" (mặc định Owner / Quản lý). Khách hàng: phải là thành viên
// space; tạo = "customer.create"; sửa THEO TỪNG KHÁCH (2026-10-23, src/lib/crm/customer-permissions.ts): quyền "của
// người khác" ("customer.edit") hoặc quyền "của mình" khi mình phụ trách khách; XOÁ chỉ CEO V6.3 (OGS-322 — deleteCustomer); đổi người phụ trách
// cần "customer.edit". Input client được zod whitelist — KHÔNG spread object client vào Prisma (nested write
// `space.members.create` → tự cấp OWNER).
// Số deal (theo stage, theo khách) chỉ đếm deal người xem thấy (security level, không bypass ADMIN).
// OGS-59: trường hồ sơ mới (pháp nhân, thương hiệu, website, đối tác, lý do chưa xác định đầu mối, 3 trường hoá đơn) ghi
// qua createCustomer / updateCustomer. 3 trường hoá đơn: chỉ "customer.billing.view" thấy / sửa — người khác gửi lên thì bỏ
// qua, dữ liệu trả về bỏ 3 trường. OGS-169: trạng thái khách (5 giá trị, cột status) + Trạng thái hồ sơ cũ + lý do hủy + luật Active
// đều qua planCustomerStatus / setCustomerStatus (src/lib/crm/customer-status-db.ts — hàm ghi trạng thái duy nhất).
// Đổi PIC chỉ đổi ownerId của khách — không đụng người được giao trên task / deal.

// ========== PIPELINE STAGES ==========

const STAGE_NOT_FOUND = "Stage không tồn tại hoặc bạn không có quyền truy cập";

const stageName = z
  .string({ error: "Tên stage không hợp lệ" })
  .trim()
  .min(1, "Tên stage không được để trống")
  .max(100, "Tên stage tối đa 100 ký tự");
const stageColor = z.string({ error: "Màu không hợp lệ" }).trim().regex(/^#[0-9a-fA-F]{3,8}$/, "Màu không hợp lệ");
const stagePhase = z.enum(["LEAD", "QUALIFIED", "WON", "LOST"], { error: "Phase không hợp lệ" });
const createStageSchema = z.object({ name: stageName, color: stageColor.optional(), phase: stagePhase.optional() });
const updateStageSchema = z.object({ name: stageName.optional(), color: stageColor.optional(), phase: stagePhase.optional() });

/** Deal Status theo bảng cố định (OGS-60): stage "Cancel" chỉ được phase Lost, "Sign off" chỉ Won… — sai nhóm thì chặn. */
function assertStagePhase(name: string, phase: string): void {
  const error = stagePhaseError(name, phase);
  if (error) throw new ActionError(error);
}

/** Stage + quyền "pipeline.manage" trên space của nó. Người ngoài space nhận cùng câu với stage không tồn tại. */
async function loadManagedStage(session: AuthSession, id: unknown): Promise<{ id: string; spaceId: string }> {
  const stageId = assertId(id, "Stage");
  const stage = await db.crmPipelineStage.findUnique({ where: { id: stageId }, select: { id: true, spaceId: true } });
  if (!stage || !(await canAccessSpace(session, stage.spaceId, "read"))) throw new ActionError(STAGE_NOT_FOUND);
  await assertSpaceAccess(session, stage.spaceId, "pipeline.manage");
  return stage;
}

export async function getPipelineStages(spaceId: string) {
  const session = await canReadSpace(spaceId);
  if (!session) return [];
  // Deal = WorkItem có stageId (model CrmDeal đã bỏ). Đếm deal mỗi stage qua _count.workItems (deal xem được).
  return db.crmPipelineStage.findMany({
    where: { spaceId },
    include: {
      _count: { select: { workItems: { where: { AND: [securityLevelWhere(session.user.id), workViewWhere(session.user.workScope)] } } } },
    },
    orderBy: { order: "asc" },
  });
}

export async function createPipelineStage(data: { name: string; color?: string; phase?: string; spaceId: string }) {
  const session = await requireAuth();
  const spaceId = await assertSpaceAccess(session, data?.spaceId, "pipeline.manage");
  const d = parseInput(createStageSchema, data);
  // Stage có tên trong bảng Deal Status cố định (OGS-60): không chọn phase → phase của nhóm; chọn sai nhóm → chặn.
  const phase = d.phase ?? canonicalDealStage(d.name)?.phase;
  assertStagePhase(d.name, phase ?? "LEAD");
  const maxOrder = await db.crmPipelineStage.findFirst({ where: { spaceId }, orderBy: { order: "desc" }, select: { order: true } });
  const stage = await db.crmPipelineStage.create({
    data: { name: d.name, ...(d.color ? { color: d.color } : {}), ...(phase ? { phase } : {}), spaceId, order: (maxOrder?.order ?? 0) + 1 },
  });
  revalidatePath(`/spaces/${spaceId}`);
  return stage;
}

// Đổi phase KHÔNG tính lại mốc Qualified / Won / Lost của deal cũ — chỉ áp dụng cho lần chuyển stage sau (spec mục 9).
export async function updatePipelineStage(id: string, data: { name?: string; color?: string; phase?: string }) {
  const session = await requireAuth();
  const current = await loadManagedStage(session, id);
  const d = parseInput(updateStageSchema, data);
  if (d.name !== undefined || d.phase !== undefined) {
    const before = await db.crmPipelineStage.findUnique({ where: { id: current.id }, select: { name: true, phase: true } });
    if (before) assertStagePhase(d.name ?? before.name, d.phase ?? before.phase);
  }
  const stage = await db.crmPipelineStage.update({
    where: { id: current.id },
    data: {
      ...(d.name !== undefined ? { name: d.name } : {}),
      ...(d.color !== undefined ? { color: d.color } : {}),
      ...(d.phase !== undefined ? { phase: d.phase } : {}),
    },
  });
  revalidatePath(`/spaces/${stage.spaceId}`);
  return stage;
}

export async function deletePipelineStage(id: string) {
  const session = await requireAuth();
  const stage = await loadManagedStage(session, id);
  // Gỡ deal (WorkItem) khỏi stage bị xoá để không còn stageId treo (FK cũng SET NULL).
  await db.$transaction([
    db.workItem.updateMany({ where: { stageId: stage.id, spaceId: stage.spaceId }, data: { stageId: null } }),
    db.crmPipelineStage.delete({ where: { id: stage.id } }),
  ]);
  revalidatePath(`/spaces/${stage.spaceId}`);
}

// ========== CUSTOMERS ==========

/**
 * Thành viên space (hoặc global ADMIN) mới đọc được khách của space — không phải thì trả rỗng / null.
 * Trả session của người đọc (truthy) để lọc deal theo security level; null = không đọc được.
 */
async function canReadSpace(spaceId: unknown): Promise<AuthSession | null> {
  const session = await requireAuth();
  return (await canAccessSpace(session, spaceId, "read")) ? session : null;
}

/**
 * Khách của space. `search` (OGS-57): tên, mã KH (CUS / KH), công ty, email, SĐT — không phân biệt hoa thường (OGS-93: bỏ
 * tìm theo Mã cũ).
 * Trang Khách hàng nạp cả danh sách 1 lần rồi tìm / lọc / view ở trình duyệt (src/lib/crm/customer-list-filter.ts — cùng
 * luật tìm); số deal mở, việc tới hạn, tương tác gần nhất gộp theo khách ở getCustomerListMetrics (không truy vấn từng dòng).
 */
export async function getCustomers(spaceId: string, filters?: { search?: string; tag?: string }) {
  const session = await canReadSpace(spaceId);
  if (!session) return [];
  const where: Record<string, unknown> = { spaceId };
  const search = typeof filters?.search === "string" ? filters.search.trim().slice(0, 200) : "";
  if (search) where.OR = (["name", "code", "company", "email", "phone"] as const).map((field) => ({
    [field]: { contains: search, mode: "insensitive" },
  }));
  if (filters?.tag) where.tags = { contains: filters.tag };
  // OGS-174: chỉ khách người xem mở được hồ sơ (Manager / Staff: team mình hoặc mình phụ trách; People: không; CEO / Finance: mọi khách).
  where.AND = [customerViewWhere(session.user.workScope)];

  const rows = await db.crmCustomer.findMany({
    where,
    // OGS-59: danh sách / Sheet không dùng 3 trường hoá đơn → không bao giờ trả ra (kể cả người có quyền).
    // OGS-93: Mã cũ không hiện ở đâu nữa → không gửi xuống trình duyệt.
    omit: { ...BILLING_OMIT, legacyCode: true },
    include: {
      owner: { select: { id: true, name: true } },
      leadSource: { select: { id: true, name: true, color: true } },
      // Cột ẩn / hiện ở danh sách khách (EXC-1477): tên người giới thiệu.
      referrer: { select: { id: true, name: true } },
      // Cột Product line của Sheet (EXC-2191): id để sửa, tên để hiện.
      productLines: { select: { productId: true, product: { select: { name: true } } } },
      // Deal = WorkItem loại "Deal" (model CrmDeal đã bỏ) mà người xem thấy.
      _count: { select: { workItems: { where: { AND: [{ workItemType: { name: "Deal" } }, securityLevelWhere(session.user.id), workViewWhere(session.user.workScope)] } } } },
    },
    orderBy: { createdAt: "desc" },
  });
  return rows.map(({ _count, ...c }) => ({ ...c, _count: { deals: _count.workItems } }));
}

/** Đối tác giới thiệu (OGS-59) chọn cho khách: phải thuộc space. Trả id + tên để ghi lịch sử. */
async function loadPartner(spaceId: string, id: string): Promise<{ id: string; name: string }> {
  const partnerId = assertId(id, "Đối tác giới thiệu");
  const partner = await db.crmPartner.findFirst({ where: { id: partnerId, spaceId }, select: { id: true, name: true } });
  if (!partner) throw new ActionError(PARTNER_NOT_FOUND);
  return partner;
}

const PARTNER_NOT_FOUND = "Đối tác không còn trong danh mục — tải lại trang rồi chọn lại";

/** Đổi đối tác giới thiệu: undefined / giữ nguyên → null (không đổi). Trả tên cũ / mới để ghi lịch sử. */
async function resolvePartnerChange(
  spaceId: string,
  currentId: string | null,
  nextId: string | null | undefined,
): Promise<{ id: string | null; oldName: string | null; newName: string | null } | null> {
  if (nextId === undefined || (nextId ?? null) === currentId) return null;
  const [next, current] = await Promise.all([
    nextId ? loadPartner(spaceId, nextId) : null,
    currentId ? db.crmPartner.findUnique({ where: { id: currentId }, select: { name: true } }) : null,
  ]);
  return { id: next?.id ?? null, oldName: current?.name ?? null, newName: next?.name ?? null };
}

/** Nguồn lead phải thuộc đúng space của khách (chặn gắn chéo space). */
async function assertCustomerRefs(spaceId: string, patch: { leadSourceId?: string | null }): Promise<void> {
  if (patch.leadSourceId) await assertOptionalSameSpaceFk(spaceId, "crmLeadSource", patch.leadSourceId);
}

/**
 * Mục danh mục (Ngành / Trạng thái hồ sơ) chọn cho khách: phải thuộc space và đang dùng (mục đã ẩn chỉ còn giữ cho khách
 * đang có). Trả id + tên để ghi lịch sử.
 */
async function loadActiveCatalogItem(kind: CustomerCatalogKind, spaceId: string, id: string): Promise<{ id: string; name: string }> {
  const itemId = assertId(id, CATALOG_LABELS[kind].title);
  const args = { where: { id: itemId, spaceId }, select: { id: true, name: true, active: true } };
  const item = kind === "industry" ? await db.crmIndustry.findFirst(args) : await db.crmProfileStatus.findFirst(args);
  if (!item || !item.active) throw new ActionError(`${CATALOG_LABELS[kind].title} không còn trong danh mục — tải lại trang rồi chọn lại`);
  return item;
}

/**
 * Đổi Ngành / Trạng thái hồ sơ (OGS-57): undefined / giữ nguyên → null (không đổi). Trạng thái hồ sơ: khách đã có trạng thái
 * thì không bỏ trống được (khách cũ chưa có thì chưa bắt buộc chọn). Trả tên cũ / mới để ghi lịch sử.
 */
async function resolveCatalogChange(
  kind: CustomerCatalogKind,
  spaceId: string,
  currentId: string | null,
  nextId: string | null | undefined,
): Promise<{ id: string | null; oldName: string | null; newName: string | null } | null> {
  if (nextId === undefined || (nextId ?? null) === currentId) return null;
  if (!nextId && kind === "profileStatus") throw new ActionError("Chọn trạng thái hồ sơ cho khách");
  const findName = (id: string) =>
    (kind === "industry"
      ? db.crmIndustry.findUnique({ where: { id }, select: { name: true } })
      : db.crmProfileStatus.findUnique({ where: { id }, select: { name: true } })
    ).then((r) => r?.name ?? null);
  const [next, oldName] = await Promise.all([
    nextId ? loadActiveCatalogItem(kind, spaceId, nextId) : null,
    currentId ? findName(currentId) : null,
  ]);
  return { id: next?.id ?? null, oldName, newName: next?.name ?? null };
}

/**
 * Nhóm phụ trách gửi kèm khi tạo / sửa khách (OGS-169). Không gửi → undefined (giữ mặc định / không đổi). "" / null → bỏ nhóm.
 * Nhóm = team V6.3 (bảng teams — OGS-166/174). CEO / Admin chọn mọi team chưa lưu trữ; Manager / Staff khi TẠO khách chỉ chọn nhóm mình (phạm vi xem khách), khi SỬA thì không đổi được
 * (canSetCustomerTeam — OGS-174). Nhóm không tồn tại → câu lỗi riêng.
 */
async function resolveCustomerTeam(
  scope: WorkViewScope,
  isBot: boolean,
  raw: string | null | undefined,
  mode: "create" | "update",
): Promise<{ id: string | null; name: string | null } | undefined> {
  if (raw === undefined) return undefined;
  const next = raw ?? null;
  const ceo = canSetCustomerTeam(scope, isBot);
  if (!ceo && (mode === "update" || next === null || scope.kind === "all" || !scope.clientTeamIds.includes(next))) {
    throw new ActionError(WORK_VIEW_MSG.customerTeamDenied);
  }
  if (next === null) return { id: null, name: null };
  const team = isId(next) ? await db.team.findFirst({ where: { id: next, archivedAt: null }, select: { id: true, name: true } }) : null;
  if (!team) throw new ActionError(WORK_VIEW_MSG.customerTeamNotFound);
  return team;
}

const teamName = async (id: string): Promise<string | null> =>
  (await db.team.findUnique({ where: { id }, select: { name: true } }))?.name ?? null;

export async function createCustomer(data: {
  name: string; email?: string; phone?: string; company?: string;
  address?: string; notes?: string; tags?: string;
  /** OGS-383: chỉ nhận space Clients; không gửi → space Clients (API / MCP / agent). Space khác → "Khách hàng chỉ được tạo trong không gian Clients". */
  spaceId?: string;
  ownerId?: string;
  leadSourceId?: string;
  /** OGS-57: Ngành, Trạng thái hồ sơ (không gửi → Pitching). Mã khách CUS### do hệ thống cấp. OGS-93: bỏ Mã cũ. */
  industryId?: string; profileStatusId?: string;
  /**
   * OGS-59: pháp nhân ký HĐ, thương hiệu, website (http:// / https://), đối tác giới thiệu, lý do chưa xác định đầu mối; MST /
   * tên xuất hoá đơn / địa chỉ thanh toán (cần "customer.billing.view" — thiếu thì bỏ qua). (OGS-394: chọn luôn Active khi tạo chỉ CEO,
   * không còn kiểm pháp nhân / PIC / đầu mối chính.)
   */
  legalEntity?: string; brand?: string; website?: string; partnerId?: string; contactUnknownReason?: string;
  taxCode?: string; invoiceName?: string; billingAddress?: string;
  /**
   * OGS-169: trạng thái 5 giá trị (không gửi → theo Trạng thái hồ sơ đã chọn, mặc định PITCHING), lý do hủy (bắt buộc khi Đã hủy), email
   * nhận hoá đơn, hạn thanh toán (ngày), nhóm phụ trách (CEO / Admin: mọi nhóm; Manager / Staff: nhóm mình).
   */
  status?: string; cancelReason?: string | null; billingEmail?: string | null; paymentTerm?: number | null; teamId?: string | null;
  /**
   * OGS-128: đầu mối chính nhập ngay ở form Thêm khách (họ tên, chức vụ, SĐT, email) — tạo cùng transaction với khách, tính
   * là "có đầu mối chính" khi chọn luôn Active.
   */
  primaryContact?: NewCustomerPrimaryContact;
}, hooks?: CreateCustomerHooks) {
  const session = await requireAuth();
  // OGS-383: khách chỉ tạo trong space Clients — không gửi space → Clients; space khác (vd Finance) / chưa có space Clients → báo lỗi, không tạo.
  const target = await resolveCustomerCreateSpaceId(data?.spaceId);
  // Thành viên space (người ngoài: SPACE_FORBIDDEN) + "customer.create" (mặc định Thành viên được tạo).
  const spaceId = await assertSpaceAccess(session, target, "customer.create");
  const d = parseInput(customerCreateSchema, data);
  const extras = parseInput(customerExtrasSchema, data);
  const infoInput = parseInput(customerInfoSchema, data);
  const contactInput = newCustomerPrimaryContactInput(data?.primaryContact);
  const primaryContact = contactInput ? parseInput(contactInputSchema, contactInput) : null;
  if (d.ownerId) await assertSpaceMemberUser(spaceId, d.ownerId, "Người phụ trách");
  // Không chọn người phụ trách mà không có "customer.edit" → mình phụ trách (để còn sửa được khách mình vừa tạo).
  const policy = await loadCustomerPolicy(session, spaceId);
  const canBilling = policy?.has("customer.billing.view") ?? false;
  const info = pickCustomerInfoPatch(infoInput, canBilling);
  const ownerId = defaultCustomerOwner(policy?.has ?? (() => false), session.user.id, d.ownerId);
  await assertCustomerRefs(spaceId, d);
  // Ngành tuỳ chọn; Trạng thái hồ sơ bắt buộc khi tạo — không gửi thì mặc định Pitching (danh mục trống → để trống).
  const industry = extras.industryId ? await loadActiveCatalogItem("industry", spaceId, extras.industryId) : null;
  const legacyStatus = extras.profileStatusId ? await loadActiveCatalogItem("profileStatus", spaceId, extras.profileStatusId) : null;
  await ensureCustomerCatalogs(spaceId);
  const isBot = session.user.role === "SYSTEM";
  const team = await resolveCustomerTeam(session.user.workScope, isBot, extras.teamId, "create");
  const partner = infoInput.partnerId ? await loadPartner(spaceId, infoInput.partnerId) : null;
  // Mã CUS + kiểm trùng tên trong CÙNG transaction: 2 người tạo cùng lúc không trùng mã; cùng tên → người sau nhận lỗi.
  // OGS-367: nơi gọi trên máy chủ (form Tạo khách của Create Studio) có thể chạy thêm việc trong CÙNG transaction (khoá chống trùng, nhãn đầu
  // tiên, đầu mối). Gọi từ trình duyệt / API / MCP không gửi được hàm → bỏ qua, hành vi như cũ.
  const beforeInsert = typeof hooks?.beforeInsert === "function" ? hooks.beforeInsert : null;
  const afterInsert = typeof hooks?.afterInsert === "function" ? hooks.afterInsert : null;
  const customer = await db.$transaction(async (tx) => {
    if (beforeInsert) await beforeInsert(tx);
    await lockCustomerNames(tx, spaceId);
    const dup = await findCustomerNameConflict(tx, spaceId, d.name);
    if (dup) throw new ActionError(duplicateNameMessage(dup));
    // OGS-169: trạng thái + Trạng thái hồ sơ cũ + lý do hủy qua hàm chung; chọn Đã hủy → phải có lý do. OGS-394: khách mới — chọn ngay
    // Đang đàm phán HĐ / Đang hoạt động chỉ CEO (người khác nhận gợi ý bước cần làm); mặc định Đang chào dịch vụ, Tạm hoãn, Ngưng hoạt động ai
    // tạo được khách cũng chọn được.
    const statusPlan = await planCustomerStatus(tx, {
      customerId: null,
      spaceId,
      current: null,
      request: { status: extras.status, legacy: legacyStatus, cancelReason: extras.cancelReason },
      change: { by: "manual", isCeo: isStatusCeo(session.user.workScope, isBot) },
    });
    const created = await tx.crmCustomer.create({
      data: {
        ...info,
        partnerId: partner?.id ?? null,
        createdById: session.user.id,
        // OGS-174: khách mới gắn team V6.3 của người tạo (User.team_id; không có team → chưa gắn); OGS-169: gửi kèm team_id thì dùng team đó.
        teamId: team !== undefined ? team.id : newCustomerTeamId(session.user.workScope),
        spaceId,
        code: await nextCustomerCode(tx, spaceId),
        normalizedName: normalizeCustomerName(d.name),
        industryId: industry?.id ?? null,
        ...statusPlan?.fields,
        leadSourceId: d.leadSourceId ?? null,
        name: d.name,
        email: d.email ?? null,
        phone: d.phone ?? null,
        company: d.company ?? null,
        address: d.address ?? null,
        notes: d.notes ?? null,
        tags: d.tags ?? null,
        ownerId,
      },
    });
    if (primaryContact) await tx.crmCustomerContact.create({ data: { ...primaryContact, customerId: created.id } });
    if (afterInsert) await afterInsert(tx, { id: created.id, ownerId: created.ownerId, industryId: created.industryId });
    return created;
  });
  await db.customerChangeLog
    .create({ data: { customerId: customer.id, field: "created", newValue: customer.name.slice(0, 1000), userId: session.user.id } })
    .catch(() => {});
  revalidatePath(`/spaces/${spaceId}`);
  return stripBillingFields(customer, canBilling);
}

export async function updateCustomer(id: string, data: Record<string, unknown>) {
  const session = await requireAuth();
  // Người ngoài space nhận cùng câu với khách không tồn tại (không lộ khách có thật). Sửa: khách mình phụ trách
  // ("customer.edit_own") hoặc "customer.edit"; đổi người phụ trách: "customer.edit".
  const access = await loadCustomerAccess(session, id);
  assertCustomerCan(access, "edit");
  const customerId = access.customer.id;
  const patch = toCustomerPatch(parseInput(customerPatchSchema, data));
  const extras = parseInput(customerExtrasSchema, data);
  const infoInput = parseInput(customerInfoSchema, data);
  const canBilling = access.policy.has("customer.billing.view");
  const info = pickCustomerInfoPatch(infoInput, canBilling);
  assertCustomerOwnerChange(access, patch.ownerId);
  const before = await db.crmCustomer.findUnique({ where: { id: customerId } });
  if (!before) throw new ActionError(CUSTOMER_NOT_FOUND);
  if (patch.ownerId && patch.ownerId !== before.ownerId) {
    await assertSpaceMemberUser(before.spaceId, patch.ownerId, "Người phụ trách");
  }
  await assertCustomerRefs(before.spaceId, patch);
  const team = await resolveCustomerTeam(session.user.workScope, session.user.role === "SYSTEM", extras.teamId, "update");
  const teamChange = team !== undefined && team.id !== before.teamId ? team : null;
  const [group, lines, industry, status, partner] = await Promise.all([
    resolveGroupChange(before.spaceId, before.customerGroupId, extras.customerGroupId),
    resolveProductLineChange(customerId, extras.productLineIds),
    resolveCatalogChange("industry", before.spaceId, before.industryId, extras.industryId),
    resolveCatalogChange("profileStatus", before.spaceId, before.profileStatusId, extras.profileStatusId),
    resolvePartnerChange(before.spaceId, before.partnerId, infoInput.partnerId),
  ]);
  // Đổi tên (OGS-57): luôn cập nhật tên chuẩn hoá; chỉ kiểm trùng khi tên chuẩn hoá đổi (đổi hoa thường / khoảng trắng
  // của chính mình → cho phép).
  const renamed = patch.name !== undefined && nameKeyChanged(before.name, patch.name);
  const changes = CUSTOMER_FIELDS.filter((f) => f in patch && asLogValue(before[f]) !== asLogValue(patch[f]));
  const infoChanges = CUSTOMER_INFO_TEXT_FIELDS.filter((f) => f in info && asLogValue(before[f]) !== asLogValue(info[f]));
  // Nhóm / Product line ghi lịch sử bằng TÊN lúc đổi (danh mục có thể đổi tên / xoá sau đó).
  const extraLogs = [
    ...(group ? [{ field: CUSTOMER_GROUP_FIELD, oldValue: group.oldName, newValue: group.newName }] : []),
    ...(lines ? [{ field: PRODUCT_LINES_FIELD, oldValue: namesLogValue(lines.oldNames), newValue: namesLogValue(lines.newNames) }] : []),
    ...(industry ? [{ field: CUSTOMER_INDUSTRY_FIELD, oldValue: industry.oldName, newValue: industry.newName }] : []),
    ...(partner ? [{ field: CUSTOMER_PARTNER_FIELD, oldValue: partner.oldName, newValue: partner.newName }] : []),
    ...(teamChange ? [{ field: "teamId", oldValue: before.teamId ? await teamName(before.teamId) : null, newValue: teamChange.name }] : []),
    ...infoChanges.map((field) => ({ field, oldValue: asLogValue(before[field]), newValue: asLogValue(info[field]) })),
  ];
  let customer;
  try {
    customer = await db.$transaction(async (tx) => {
      if (renamed) {
        await lockCustomerNames(tx, before.spaceId);
        const dup = await findCustomerNameConflict(tx, before.spaceId, patch.name!, customerId);
        if (dup) throw new ActionError(duplicateNameMessage(dup));
      }
      const updated = await tx.crmCustomer.update({
        where: { id: customerId },
        data: {
          ...patch,
          ...info,
          ...(partner ? { partnerId: partner.id } : {}),
          ...(patch.name !== undefined ? { normalizedName: normalizeCustomerName(patch.name) } : {}),
          ...(group ? { customerGroupId: group.id } : {}),
          ...(industry ? { industryId: industry.id } : {}),
          ...(teamChange ? { teamId: teamChange.id } : {}),
        },
      });
      // OGS-169: đổi trạng thái (status API / Trạng thái hồ sơ chọn ở màn cũ / lý do hủy) qua hàm ghi chung — Đã hủy bắt buộc lý do, ghi cả
      // Trạng thái hồ sơ cũ theo ánh xạ + lịch sử. OGS-394: luật chọn tay (form Sửa, API, MCP cùng luật với dải trạng thái) — 3 ô đầu với
      // khách mới chỉ CEO; không còn kiểm luật Active cũ.
      const statusPlan = await setCustomerStatus(tx, {
        customerId,
        spaceId: before.spaceId,
        request: {
          status: extras.status,
          legacy: status?.id && status.newName ? { id: status.id, name: status.newName } : undefined,
          cancelReason: extras.cancelReason,
        },
        change: { by: "manual", isCeo: isStatusCeo(session.user.workScope, session.user.role === "SYSTEM") },
        userId: session.user.id,
      });
      if (lines) {
        await tx.crmCustomerProductLine.deleteMany({ where: { customerId, productId: { notIn: lines.ids } } });
        if (lines.ids.length > 0) {
          await tx.crmCustomerProductLine.createMany({ data: lines.ids.map((productId) => ({ customerId, productId })), skipDuplicates: true });
        }
      }
      if (changes.length > 0 || extraLogs.length > 0) {
        await tx.customerChangeLog.createMany({
          data: [
            ...changes.map((field) => ({ field, oldValue: asLogValue(before[field]), newValue: asLogValue(patch[field]) })),
            ...extraLogs,
          ].map((c) => ({ ...c, customerId, userId: session.user.id })),
        });
      }
      return statusPlan?.changed ? { ...updated, ...statusPlan.fields } : updated;
    });
  } catch (err) {
    // Nhóm / Product line vừa bị xoá đúng lúc lưu → lỗi khoá ngoại (P2003): báo câu dễ hiểu thay cho lỗi chung.
    if ((group || lines || industry || status || partner) && isForeignKeyError(err)) {
      throw new ActionError(
        lines ? PRODUCT_LINE_NOT_FOUND : group ? GROUP_NOT_FOUND : partner ? PARTNER_NOT_FOUND : "Danh mục vừa bị xoá — tải lại trang rồi chọn lại",
      );
    }
    throw err;
  }
  revalidatePath(`/spaces/${before.spaceId}`);
  return stripBillingFields(customer, canBilling);
}

/**
 * Đổi Mã KH (OGS-93) — CHỈ Admin hệ thống (User.role ADMIN), kiểm ở dòng đầu. Mã mới đúng dạng CUS + 3 chữ số, không trùng
 * khách nào trong space (trùng → nêu tên khách đang giữ). 1 transaction: cập nhật mã + nâng bộ đếm CUS bằng GREATEST (không
 * lùi) + ghi Lịch sử thay đổi "Mã KH: X → Y". Lỗi → không ghi gì. Deal / dự án / việc / hoạt động nối theo id → không đổi.
 */
export async function changeCustomerCode(customerId: string, newCode: string): Promise<{ code: string }> {
  const session = await requireAuth();
  if (!isSystemAdmin(session)) throw new ActionError(CUSTOMER_CODE_ADMIN_ONLY);
  const id = assertId(customerId, "Khách hàng");
  let result;
  try {
    result = await db.$transaction((tx) => changeCustomerCodeWith(prismaCustomerCodeStore(tx), { customerId: id, newCode, userId: session.user.id }));
  } catch (err) {
    // Khách khác vừa nhận đúng mã này cùng lúc (unique spaceId + code).
    if ((err as { code?: unknown })?.code === "P2002") throw new ActionError("Mã này vừa có khách khác dùng — tải lại trang rồi thử lại");
    throw err;
  }
  revalidatePath(`/spaces/${result.spaceId}`);
  return { code: result.newCode };
}

/**
 * Đổi nhóm khách (EXC-2176): undefined / giữ nguyên → null (không đổi). Nhóm mới phải thuộc space của khách và đang dùng
 * (nhóm đã ngừng dùng chỉ còn giữ cho khách cũ). Trả tên cũ / mới để ghi lịch sử.
 */
async function resolveGroupChange(
  spaceId: string,
  currentId: string | null,
  nextId: string | null | undefined,
): Promise<{ id: string | null; oldName: string | null; newName: string | null } | null> {
  if (nextId === undefined || (nextId ?? null) === currentId) return null;
  const [next, current] = await Promise.all([
    nextId ? db.crmCustomerGroup.findFirst({ where: { id: assertId(nextId, "Nhóm khách"), spaceId }, select: { id: true, name: true, active: true } }) : null,
    currentId ? db.crmCustomerGroup.findUnique({ where: { id: currentId }, select: { name: true } }) : null,
  ]);
  if (nextId && (!next || !next.active)) throw new ActionError(GROUP_NOT_FOUND);
  return { id: next?.id ?? null, oldName: current?.name ?? null, newName: next?.name ?? null };
}

/** Product line đã dùng (EXC-2176): undefined / cùng danh sách → null. Mọi id phải có trong danh mục Product line. */
async function resolveProductLineChange(
  customerId: string,
  nextIds: string[] | undefined,
): Promise<{ ids: string[]; oldNames: string[]; newNames: string[] } | null> {
  if (nextIds === undefined) return null;
  const ids = uniqueIds(nextIds);
  const current = await db.crmCustomerProductLine.findMany({ where: { customerId }, select: { productId: true, product: { select: { name: true } } } });
  if (sameIdSet(current.map((c) => c.productId), ids)) return null;
  const found = ids.length > 0 ? await db.product.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : [];
  if (found.length !== ids.length) throw new ActionError(PRODUCT_LINE_NOT_FOUND);
  return { ids, oldNames: current.map((c) => c.product.name), newNames: found.map((p) => p.name) };
}

/** Prisma: vi phạm khoá ngoại (P2003) / quan hệ bắt buộc (P2014). */
const FK_ERROR_CODES = ["P2003", "P2014"];

const isForeignKeyError = (err: unknown): boolean =>
  typeof err === "object" && err !== null && FK_ERROR_CODES.includes(String((err as { code?: unknown }).code));

// Xoá khách (OGS-322 — Anna 27/12 "Chỉ CEO có quyền này"): CHỈ CEO V6.3 (khoá client.delete + là CEO V6.3, người thật — Admin, người phụ trách,
// vai khác, bot / MCP → "Chỉ CEO V6.3 xoá được…"). Máy chủ đếm lại dữ liệu liên quan trong cùng transaction ngay trước khi xoá: có nhãn,
// việc, dự án, hợp đồng, báo giá, phụ lục, hoá đơn, khoản chi, working link, NMV, booking… → KHÔNG xoá, trả số lượng từng loại + gợi ý đổi
// trạng thái sang Ngừng. Không còn xoá kéo theo báo giá / phụ lục. Ghi audit_log. Luật: src/lib/crm/client-delete-server.ts.

export type DeleteCustomerResult = ClientDeleteResult;

export async function deleteCustomer(id: string): Promise<DeleteCustomerResult> {
  const session = await requireAuth();
  const { spaceId, ...result } = await deleteCustomerAsCeo(session, id);
  if (result.status === "deleted") revalidatePath(`/spaces/${spaceId}`, "layout");
  return result;
}

// OGS-444 — CEO xoá hẳn khách kèm dữ liệu phụ (nút ⋯ Xoá ở Tổng quan CEO > Danh mục khách hàng; áp cho mọi khách). Chỉ CEO V6.3 — máy
// chủ kiểm lại mọi lần gọi (người khác / bot / MCP → "Chỉ CEO V6.3 xoá được…"). Xem trước chỉ đếm; xoá thật đếm lại trong transaction, còn
// hợp đồng / hoá đơn / lần thu / … → không xoá, trả từng loại. Luật: src/lib/crm/client-delete-server.ts.

export type CustomerPurgePreviewResult = CustomerPurgePreview;
export type PurgeCustomerResult = CustomerPurgeResult;

export async function previewCustomerPurge(id: string): Promise<CustomerPurgePreviewResult> {
  const session = await requireAuth();
  const { spaceId: _spaceId, ...preview } = await previewCustomerPurgeAsCeo(session, id);
  void _spaceId;
  return preview;
}

export async function purgeCustomer(id: string): Promise<PurgeCustomerResult> {
  const session = await requireAuth();
  const { spaceId, ...result } = await purgeCustomerAsCeo(session, id);
  if (result.status === "deleted") {
    revalidatePath(`/spaces/${spaceId}`, "layout");
    revalidatePath("/ceo");
  }
  return result;
}

const bulkDeleteSchema = z
  .array(z.string().min(1).max(40), "Danh sách khách không hợp lệ")
  .min(1, "Chưa chọn khách hàng nào")
  .max(BULK_CLIENT_DELETE_MAX, `Mỗi lần xoá tối đa ${BULK_CLIENT_DELETE_MAX} khách`);

export type BulkDeleteCustomersResult = BulkClientDeleteResult;

/**
 * Xoá nhiều khách đã chọn trong 1 space (CEO V6.3 — OGS-322). Xử lý TỪNG khách: khách có dữ liệu liên quan / không tìm thấy → bỏ qua, trả lý
 * do (không huỷ cả lô); khách còn lại xoá.
 */
export async function deleteCustomers(spaceId: string, ids: string[]): Promise<BulkDeleteCustomersResult> {
  const session = await requireAuth();
  const wanted = [...new Set(parseInput(bulkDeleteSchema, ids))];
  const { spaceIds, ...result } = await deleteCustomersAsCeo(session, wanted, assertId(spaceId, "Space"));
  for (const sid of spaceIds) revalidatePath(`/spaces/${sid}`, "layout");
  return result;
}
