"use server";

import { workViewWhere } from "@/lib/tasks/work-view-model";
import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { requireAuth } from "@/lib/require-auth";
import { assertSpaceAccess, assertSpaceMemberUser, canAccessSpace, securityLevelWhere } from "@/lib/authz";
import { requireSales, type SalesAccess } from "@/lib/sales/access";
import { nextCode } from "@/lib/crm/codes";
import { parseInput } from "@/lib/validations/goal";
import {
  CAMPAIGN_STATUSES,
  CONTACT_STATUSES,
  DEFAULT_FAIL_REASONS,
  activityForResult,
  activityTypeForResult,
  campaignStats,
  contactResultError,
  type CampaignStats,
  type ContactStatus,
  type PickableCustomer,
} from "@/lib/crm/campaign";

// Chiến dịch tiếp thị (QMSDEV-20, docs/specs/CRM-campaign.md).
// Quyền (space CRM): xem = thành viên. Tạo = "customer.create". Sửa / xoá chiến dịch, thêm / bớt khách, đổi người thực hiện =
// người phụ trách hoặc người tạo chiến dịch, hoặc "customer.edit". Ghi kết quả 1 khách = người thực hiện khách đó, người phụ
// trách chiến dịch, hoặc "customer.edit". Danh mục lý do thất bại = "pipeline.manage".
// Ghi kết quả → 1 hoạt động trên thẻ khách (CustomerActivity) để sale khác thấy lịch sử.

const values = <T extends readonly { value: string }[]>(list: T) => list.map((x) => x.value) as [T[number]["value"], ...T[number]["value"][]];
const idSchema = z.string().min(1).max(40);
const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Ngày không hợp lệ").nullish().or(z.literal("").transform(() => null));
const CAMPAIGN_NOT_FOUND = "Chiến dịch không tồn tại hoặc bạn không có quyền";
const CONTACT_NOT_FOUND = "Khách trong chiến dịch không tồn tại hoặc bạn không có quyền";

const isoDate = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const toDate = (s: string | null | undefined) => (s ? new Date(`${s}T00:00:00Z`) : null);

// ========== Quyền ==========

type CampaignRef = { id: string; spaceId: string; code: string; name: string; ownerId: string | null; createdById: string };

function canManageCampaign(access: SalesAccess, c: Pick<CampaignRef, "ownerId" | "createdById">): boolean {
  return access.hasSpace("customer.edit") || c.ownerId === access.userId || c.createdById === access.userId;
}

async function loadCampaign(campaignId: unknown): Promise<{ access: SalesAccess; campaign: CampaignRef }> {
  if (typeof campaignId !== "string" || !campaignId || campaignId.length > 40) throw new ActionError(CAMPAIGN_NOT_FOUND);
  const session = await requireAuth();
  const campaign = await db.crmCampaign.findUnique({
    where: { id: campaignId },
    select: { id: true, spaceId: true, code: true, name: true, ownerId: true, createdById: true },
  });
  if (!campaign || !(await canAccessSpace(session, campaign.spaceId, "read"))) throw new ActionError(CAMPAIGN_NOT_FOUND);
  return { access: await requireSales(campaign.spaceId), campaign };
}

async function loadManagedCampaign(campaignId: unknown) {
  const r = await loadCampaign(campaignId);
  if (!canManageCampaign(r.access, r.campaign)) {
    throw new ActionError('Chỉ người phụ trách / người tạo chiến dịch hoặc người có quyền "Sửa khách hàng của người khác" mới sửa được chiến dịch');
  }
  return r;
}

// ========== Danh sách / chi tiết ==========

export interface CampaignListItem {
  id: string;
  code: string;
  name: string;
  status: string;
  startDate: string | null;
  endDate: string | null;
  owner: { id: string; name: string; avatarUrl: string | null } | null;
  stats: CampaignStats;
  createdAt: string;
}

export async function listCampaigns(spaceId: string): Promise<CampaignListItem[]> {
  const access = await requireSales(spaceId);
  const rows = await db.crmCampaign.findMany({
    where: { spaceId: access.spaceId },
    select: {
      id: true, code: true, name: true, status: true, startDate: true, endDate: true, createdAt: true,
      owner: { select: { id: true, name: true, avatarUrl: true } },
      contacts: { select: { status: true, dealId: true, reason: { select: { id: true, name: true } } } },
    },
    orderBy: [{ createdAt: "desc" }],
    take: 1000,
  });
  return rows.map(({ contacts, startDate, endDate, createdAt, ...r }) => ({
    ...r,
    startDate: isoDate(startDate),
    endDate: isoDate(endDate),
    createdAt: createdAt.toISOString(),
    stats: campaignStats(contacts),
  }));
}

export interface CampaignContactRow {
  id: string;
  status: ContactStatus;
  note: string | null;
  lastContactAt: string | null;
  assignee: { id: string; name: string; avatarUrl: string | null } | null;
  reason: { id: string; name: string } | null;
  deal: { id: string; key: string; title: string; stage: string | null } | null;
  customer: { id: string; code: string | null; name: string; phone: string | null; province: string | null; ownerName: string | null };
  /** Người xem được ghi kết quả khách này. */
  canEdit: boolean;
}

export interface CampaignDetail {
  id: string;
  code: string;
  name: string;
  description: string | null;
  status: string;
  startDate: string | null;
  endDate: string | null;
  owner: { id: string; name: string; avatarUrl: string | null } | null;
  createdBy: { id: string; name: string };
  createdAt: string;
  stats: CampaignStats;
  contacts: CampaignContactRow[];
  canManage: boolean;
  meId: string;
}

export async function getCampaign(spaceId: string, campaignId: string): Promise<CampaignDetail | null> {
  const access = await requireSales(spaceId);
  if (typeof campaignId !== "string" || !campaignId || campaignId.length > 40) return null;
  const c = await db.crmCampaign.findFirst({
    where: { id: campaignId, spaceId: access.spaceId },
    select: {
      id: true, code: true, name: true, description: true, status: true, startDate: true, endDate: true, createdAt: true, ownerId: true, createdById: true,
      owner: { select: { id: true, name: true, avatarUrl: true } },
      createdBy: { select: { id: true, name: true } },
      contacts: {
        select: {
          id: true, status: true, note: true, lastContactAt: true, dealId: true, assigneeId: true,
          assignee: { select: { id: true, name: true, avatarUrl: true } },
          reason: { select: { id: true, name: true } },
          deal: { select: { id: true, title: true, taskNumber: true, stage: { select: { name: true } }, space: { select: { key: true } } } },
          customer: { select: { id: true, code: true, name: true, phone: true, province: true, owner: { select: { name: true } } } },
        },
        orderBy: [{ createdAt: "asc" }],
      },
    },
  });
  if (!c) return null;
  const canManage = canManageCampaign(access, c);
  const editAll = canManage || access.hasSpace("customer.edit");
  // Deal ẩn theo security level → không lộ tiêu đề deal người xem không được thấy.
  const dealIds = c.contacts.map((x) => x.dealId).filter((x): x is string => !!x);
  const visibleDeals = dealIds.length
    ? new Set((await db.workItem.findMany({ where: { id: { in: dealIds }, ...access.itemWhere }, select: { id: true } })).map((d) => d.id))
    : new Set<string>();
  return {
    id: c.id,
    code: c.code,
    name: c.name,
    description: c.description,
    status: c.status,
    startDate: isoDate(c.startDate),
    endDate: isoDate(c.endDate),
    owner: c.owner,
    createdBy: c.createdBy,
    createdAt: c.createdAt.toISOString(),
    stats: campaignStats(c.contacts),
    canManage,
    meId: access.userId,
    contacts: c.contacts.map((x) => ({
      id: x.id,
      status: x.status as ContactStatus,
      note: x.note,
      lastContactAt: x.lastContactAt?.toISOString() ?? null,
      assignee: x.assignee,
      reason: x.reason,
      deal: x.deal && visibleDeals.has(x.deal.id)
        ? { id: x.deal.id, key: `${x.deal.space?.key ?? ""}-${x.deal.taskNumber ?? ""}`, title: x.deal.title, stage: x.deal.stage?.name ?? null }
        : null,
      customer: { id: x.customer.id, code: x.customer.code, name: x.customer.name, phone: x.customer.phone, province: x.customer.province, ownerName: x.customer.owner?.name ?? null },
      canEdit: editAll || x.assigneeId === access.userId,
    })),
  };
}

/** Chiến dịch có khách này (thẻ khách hàng). */
export async function getCustomerCampaigns(spaceId: string, customerId: string) {
  const access = await requireSales(spaceId);
  if (typeof customerId !== "string" || !customerId || customerId.length > 40) return [];
  const rows = await db.crmCampaignContact.findMany({
    where: { customerId, campaign: { spaceId: access.spaceId } },
    select: {
      id: true, status: true, note: true, lastContactAt: true,
      assignee: { select: { id: true, name: true } },
      reason: { select: { name: true } },
      campaign: { select: { id: true, code: true, name: true, status: true } },
    },
    orderBy: { createdAt: "desc" },
  });
  return rows.map((r) => ({ ...r, lastContactAt: r.lastContactAt?.toISOString() ?? null }));
}

// ========== Tạo / sửa / xoá chiến dịch ==========

const campaignSchema = z.object({
  name: z.string({ error: "Tên chiến dịch không hợp lệ" }).trim().min(1, "Nhập tên chiến dịch").max(200, "Tên tối đa 200 ký tự"),
  description: z.string().trim().max(10_000, "Mô tả tối đa 10.000 ký tự").nullish(),
  status: z.enum(values(CAMPAIGN_STATUSES), { error: "Trạng thái không hợp lệ" }).optional(),
  startDate: dateSchema,
  endDate: dateSchema,
  ownerId: idSchema.nullish().or(z.literal("").transform(() => null)),
});

function assertDateRange(start: string | null | undefined, end: string | null | undefined) {
  if (start && end && start > end) throw new ActionError("Ngày kết thúc phải sau ngày bắt đầu");
}

export async function createCampaign(data: { spaceId: string } & z.input<typeof campaignSchema>): Promise<{ id: string }> {
  const session = await requireAuth();
  const spaceId = await assertSpaceAccess(session, data?.spaceId, "customer.create");
  await requireSales(spaceId);
  const d = parseInput(campaignSchema, data);
  assertDateRange(d.startDate, d.endDate);
  // Không chọn → mình phụ trách.
  const ownerId = d.ownerId === undefined || d.ownerId === null ? session.user.id : await assertSpaceMemberUser(spaceId, d.ownerId, "Người phụ trách");
  const c = await db.$transaction(async (tx) =>
    tx.crmCampaign.create({
      data: {
        spaceId,
        code: await nextCode(tx, spaceId, "CD"),
        name: d.name,
        description: d.description || null,
        status: d.status ?? "RUNNING",
        startDate: toDate(d.startDate),
        endDate: toDate(d.endDate),
        ownerId,
        createdById: session.user.id,
      },
      select: { id: true },
    }),
  );
  revalidatePath(`/spaces/${spaceId}/campaigns`);
  return c;
}

export async function updateCampaign(campaignId: string, data: Partial<z.input<typeof campaignSchema>>) {
  const { campaign } = await loadManagedCampaign(campaignId);
  const d = parseInput(campaignSchema.partial(), data);
  const before = await db.crmCampaign.findUnique({ where: { id: campaign.id }, select: { startDate: true, endDate: true } });
  assertDateRange(d.startDate !== undefined ? d.startDate : isoDate(before?.startDate ?? null), d.endDate !== undefined ? d.endDate : isoDate(before?.endDate ?? null));
  if (d.ownerId) await assertSpaceMemberUser(campaign.spaceId, d.ownerId, "Người phụ trách");
  await db.crmCampaign.update({
    where: { id: campaign.id },
    data: {
      ...(d.name !== undefined ? { name: d.name } : {}),
      ...(d.description !== undefined ? { description: d.description || null } : {}),
      ...(d.status !== undefined ? { status: d.status } : {}),
      ...(d.startDate !== undefined ? { startDate: toDate(d.startDate) } : {}),
      ...(d.endDate !== undefined ? { endDate: toDate(d.endDate) } : {}),
      ...(d.ownerId !== undefined ? { ownerId: d.ownerId } : {}),
    },
  });
  revalidatePath(`/spaces/${campaign.spaceId}/campaigns`, "layout");
}

/** Xoá chiến dịch + danh sách khách trong đó (khách, deal, hoạt động đã ghi trên thẻ khách giữ nguyên). */
export async function deleteCampaign(campaignId: string) {
  const { campaign } = await loadManagedCampaign(campaignId);
  await db.crmCampaign.delete({ where: { id: campaign.id } });
  revalidatePath(`/spaces/${campaign.spaceId}/campaigns`, "layout");
}

// ========== Khách trong chiến dịch ==========

/** Khách của space để chọn thêm vào chiến dịch (kèm cờ đã có trong chiến dịch). */
export async function getPickableCustomers(campaignId: string): Promise<(PickableCustomer & { inCampaign: boolean })[]> {
  const { access, campaign } = await loadManagedCampaign(campaignId);
  const [rows, existing] = await Promise.all([
    db.crmCustomer.findMany({
      // OGS-174: chỉ khách người gọi mở được hồ sơ (Manager / Staff: khách team mình hoặc mình phụ trách).
      where: { AND: [{ spaceId: campaign.spaceId }, access.customerWhere] },
      select: {
        id: true, code: true, name: true, phone: true, province: true, contactType: true, ownerId: true, leadSourceId: true,
        productLines: { select: { productId: true } },
      },
      orderBy: { name: "asc" },
      take: 20_000,
    }),
    db.crmCampaignContact.findMany({ where: { campaignId: campaign.id }, select: { customerId: true } }),
  ]);
  const inSet = new Set(existing.map((e) => e.customerId));
  return rows.map(({ productLines, ...r }) => ({ ...r, productLineIds: productLines.map((p) => p.productId), inCampaign: inSet.has(r.id) }));
}

/** Thêm khách (bỏ qua khách đã có). Người thực hiện mặc định = người phụ trách chiến dịch. */
export async function addCampaignContacts(campaignId: string, customerIds: string[]): Promise<{ added: number; skipped: number }> {
  const { access, campaign } = await loadManagedCampaign(campaignId);
  const ids = [...new Set(parseInput(z.array(idSchema).min(1, "Chọn ít nhất 1 khách").max(5000, "Tối đa 5.000 khách mỗi lần"), customerIds))];
  const valid = await db.crmCustomer.findMany({ where: { AND: [{ id: { in: ids }, spaceId: campaign.spaceId }, access.customerWhere] }, select: { id: true } });
  if (valid.length !== ids.length) throw new ActionError("Có khách không thuộc space này");
  const r = await db.crmCampaignContact.createMany({
    data: ids.map((customerId) => ({ campaignId: campaign.id, customerId, assigneeId: campaign.ownerId, addedById: access.userId })),
    skipDuplicates: true,
  });
  revalidatePath(`/spaces/${campaign.spaceId}/campaigns/${campaign.id}`);
  return { added: r.count, skipped: ids.length - r.count };
}

export async function removeCampaignContacts(campaignId: string, contactIds: string[]) {
  const { campaign } = await loadManagedCampaign(campaignId);
  const ids = parseInput(z.array(idSchema).min(1).max(5000), contactIds);
  await db.crmCampaignContact.deleteMany({ where: { id: { in: ids }, campaignId: campaign.id } });
  revalidatePath(`/spaces/${campaign.spaceId}/campaigns/${campaign.id}`);
}

/** Đổi người thực hiện cho nhiều khách (null = bỏ gán). */
export async function assignCampaignContacts(campaignId: string, contactIds: string[], assigneeId: string | null) {
  const { campaign } = await loadManagedCampaign(campaignId);
  const ids = parseInput(z.array(idSchema).min(1).max(5000), contactIds);
  const assignee = assigneeId ? await assertSpaceMemberUser(campaign.spaceId, assigneeId, "Người thực hiện") : null;
  await db.crmCampaignContact.updateMany({ where: { id: { in: ids }, campaignId: campaign.id }, data: { assigneeId: assignee } });
  revalidatePath(`/spaces/${campaign.spaceId}/campaigns/${campaign.id}`);
}

async function loadContact(contactId: unknown) {
  if (typeof contactId !== "string" || !contactId || contactId.length > 40) throw new ActionError(CONTACT_NOT_FOUND);
  const session = await requireAuth();
  const contact = await db.crmCampaignContact.findUnique({
    where: { id: contactId },
    select: {
      id: true, status: true, assigneeId: true, customerId: true, dealId: true, reasonId: true, note: true,
      campaign: { select: { id: true, spaceId: true, code: true, name: true, ownerId: true, createdById: true } },
    },
  });
  if (!contact || !(await canAccessSpace(session, contact.campaign.spaceId, "read"))) throw new ActionError(CONTACT_NOT_FOUND);
  const access = await requireSales(contact.campaign.spaceId);
  const can = canManageCampaign(access, contact.campaign) || contact.assigneeId === access.userId;
  if (!can) throw new ActionError("Chỉ người thực hiện khách này hoặc người phụ trách chiến dịch mới ghi được kết quả");
  return { access, contact };
}

const resultSchema = z.object({
  status: z.enum(values(CONTACT_STATUSES), { error: "Kết quả không hợp lệ" }),
  reasonId: idSchema.nullish().or(z.literal("").transform(() => null)),
  note: z.string().trim().max(5000, "Ghi chú tối đa 5.000 ký tự").nullish(),
});

/** Ghi kết quả 1 khách + ghi 1 hoạt động lên thẻ khách. */
export async function updateCampaignContact(contactId: string, data: z.input<typeof resultSchema>) {
  const { access, contact } = await loadContact(contactId);
  const d = parseInput(resultSchema, data);
  const reasonId = d.status === "NOT_INTERESTED" ? d.reasonId ?? null : null;
  const err = contactResultError(d.status, reasonId);
  if (err) throw new ActionError(err);
  const reason = reasonId
    ? await db.crmCampaignReason.findFirst({ where: { id: reasonId, spaceId: contact.campaign.spaceId }, select: { name: true } })
    : null;
  if (reasonId && !reason) throw new ActionError("Lý do thất bại không hợp lệ");
  const note = d.note || null;
  const changed = d.status !== contact.status || reasonId !== contact.reasonId || note !== contact.note;
  if (!changed) return;
  const now = new Date();
  await db.$transaction(async (tx) => {
    await tx.crmCampaignContact.update({
      where: { id: contact.id },
      data: { status: d.status, reasonId, note, ...(d.status !== "PENDING" ? { lastContactAt: now } : {}) },
    });
    if (d.status !== "PENDING") {
      const act = activityForResult({ campaignCode: contact.campaign.code, campaignName: contact.campaign.name, status: d.status, reasonName: reason?.name, note });
      await tx.customerActivity.create({
        data: {
          spaceId: contact.campaign.spaceId,
          customerId: contact.customerId,
          type: activityTypeForResult(d.status),
          title: act.title,
          note: act.note,
          occurredAt: now,
          dealId: contact.dealId,
          createdById: access.userId,
        },
      });
    }
  });
  revalidatePath(`/spaces/${contact.campaign.spaceId}/campaigns/${contact.campaign.id}`);
  revalidatePath(`/spaces/${contact.campaign.spaceId}/customers/${contact.customerId}`);
}

/**
 * Gắn deal (deal của đúng khách này, cùng space) vào khách trong chiến dịch — dùng sau khi tạo deal từ chiến dịch hoặc chọn deal
 * có sẵn. Tự chuyển kết quả sang "Có nhu cầu" + ghi hoạt động. dealId null = gỡ liên kết.
 */
export async function linkCampaignContactDeal(contactId: string, dealId: string | null) {
  const { access, contact } = await loadContact(contactId);
  const id = dealId === null ? null : parseInput(idSchema, dealId);
  let dealLabel: string | null = null;
  if (id) {
    const deal = await db.workItem.findFirst({
      where: { id, spaceId: contact.campaign.spaceId, customerId: contact.customerId, ...access.itemWhere },
      select: { title: true, taskNumber: true, space: { select: { key: true } } },
    });
    if (!deal) throw new ActionError("Deal không thuộc khách này");
    dealLabel = `${deal.space?.key ?? ""}-${deal.taskNumber ?? ""} ${deal.title}`.trim();
  }
  const now = new Date();
  await db.$transaction(async (tx) => {
    await tx.crmCampaignContact.update({
      where: { id: contact.id },
      data: { dealId: id, ...(id ? { status: "INTERESTED", reasonId: null, lastContactAt: now } : {}) },
    });
    if (id) {
      const act = activityForResult({ campaignCode: contact.campaign.code, campaignName: contact.campaign.name, status: "INTERESTED", dealLabel, note: null });
      await tx.customerActivity.create({
        data: { spaceId: contact.campaign.spaceId, customerId: contact.customerId, type: "NOTE", title: `${act.title} → chuyển Deal`.slice(0, 200), note: act.note, occurredAt: now, dealId: id, createdById: access.userId },
      });
    }
  });
  revalidatePath(`/spaces/${contact.campaign.spaceId}/campaigns/${contact.campaign.id}`);
}

/** Deal hiện có của khách (để gắn vào chiến dịch). */
export async function getCustomerDealOptions(contactId: string) {
  const { access, contact } = await loadContact(contactId);
  const deals = await db.workItem.findMany({
    where: { spaceId: contact.campaign.spaceId, customerId: contact.customerId, workItemType: { name: "Deal" }, ...access.itemWhere },
    select: { id: true, title: true, taskNumber: true, space: { select: { key: true } }, stage: { select: { name: true } } },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  return deals.map((d) => ({ id: d.id, label: `${d.space?.key ?? ""}-${d.taskNumber ?? ""} ${d.title}${d.stage ? ` · ${d.stage.name}` : ""}` }));
}

// ========== Lý do thất bại ==========

const reasonName = z.string({ error: "Tên lý do không hợp lệ" }).trim().min(1, "Nhập tên lý do").max(100, "Tối đa 100 ký tự");
const DUP_REASON = "Đã có lý do cùng tên";

async function seedReasons(spaceId: string) {
  if ((await db.crmCampaignReason.count({ where: { spaceId } })) > 0) return;
  await db.crmCampaignReason.createMany({ data: DEFAULT_FAIL_REASONS.map((name, order) => ({ spaceId, name, order })), skipDuplicates: true });
}

/** Lý do thất bại (có sẵn danh sách mặc định khi space chưa có). */
export async function listCampaignReasons(spaceId: string) {
  const access = await requireSales(spaceId);
  await seedReasons(access.spaceId);
  const rows = await db.crmCampaignReason.findMany({
    where: { spaceId: access.spaceId },
    select: { id: true, name: true, active: true, _count: { select: { contacts: true } } },
    orderBy: [{ order: "asc" }, { name: "asc" }],
  });
  return rows.map(({ _count, ...r }) => ({ ...r, usage: _count.contacts }));
}

function rethrowDup(err: unknown): never {
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") throw new ActionError(DUP_REASON);
  throw err;
}

export async function createCampaignReason(spaceId: string, name: string) {
  const session = await requireAuth();
  const sid = await assertSpaceAccess(session, spaceId, "pipeline.manage");
  const n = parseInput(reasonName, name);
  const max = await db.crmCampaignReason.aggregate({ where: { spaceId: sid }, _max: { order: true } });
  const r = await db.crmCampaignReason.create({ data: { spaceId: sid, name: n, order: (max._max.order ?? -1) + 1 }, select: { id: true, name: true } }).catch(rethrowDup);
  revalidatePath(`/spaces/${sid}`, "layout");
  return r;
}

async function loadReason(id: unknown) {
  const session = await requireAuth();
  if (typeof id !== "string" || !id || id.length > 40) throw new ActionError("Lý do không tồn tại");
  const r = await db.crmCampaignReason.findUnique({ where: { id }, select: { id: true, spaceId: true } });
  if (!r || !(await canAccessSpace(session, r.spaceId, "read"))) throw new ActionError("Lý do không tồn tại");
  await assertSpaceAccess(session, r.spaceId, "pipeline.manage");
  return r;
}

export async function updateCampaignReason(id: string, data: { name?: string; active?: boolean }) {
  const r = await loadReason(id);
  const d = parseInput(z.object({ name: reasonName.optional(), active: z.boolean().optional() }), data);
  await db.crmCampaignReason.update({ where: { id: r.id }, data: d }).catch(rethrowDup);
  revalidatePath(`/spaces/${r.spaceId}`, "layout");
}

export async function deleteCampaignReason(id: string) {
  const r = await loadReason(id);
  const used = await db.crmCampaignContact.count({ where: { reasonId: r.id } });
  if (used > 0) throw new ActionError(`Lý do đang dùng cho ${used} khách — hãy chọn "Ngừng dùng" thay vì xoá`);
  await db.crmCampaignReason.delete({ where: { id: r.id } });
  revalidatePath(`/spaces/${r.spaceId}`, "layout");
}

/** Chiến dịch đã chuyển khách thành deal này (trang deal → link ngược về chiến dịch). */
export async function getDealCampaigns(dealId: string) {
  if (typeof dealId !== "string" || !dealId || dealId.length > 40) return [];
  const session = await requireAuth();
  const deal = await db.workItem.findFirst({
    where: { AND: [{ id: dealId }, securityLevelWhere(session.user.id), workViewWhere(session.user.workScope)] },
    select: { spaceId: true },
  });
  if (!deal?.spaceId || !(await canAccessSpace(session, deal.spaceId, "read"))) return [];
  return db.crmCampaignContact.findMany({
    where: { dealId, campaign: { spaceId: deal.spaceId } },
    select: { id: true, status: true, campaign: { select: { id: true, code: true, name: true } } },
  });
}
