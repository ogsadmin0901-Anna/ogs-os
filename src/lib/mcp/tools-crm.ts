import "server-only";
import { customerViewWhere } from "@/lib/tasks/work-view-model";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { listReadableSpaceIds, readableWorkItemWhere } from "@/lib/authz";
import { requireSales } from "@/lib/sales/access";
import type { AuthSession } from "@/lib/require-auth";
import { chatPeopleWhere } from "@/lib/system-users";
import { absoluteUrl } from "@/lib/discussion/model";
import { dealOutcome } from "@/lib/crm/deal-outcome";
import { DEAL_STATUS_LABEL } from "@/lib/crm/deal-model";
import { contactChannelLabel, contactRoleLabel } from "@/lib/crm/customer-info-model";
import { VIA_CLAUDE_FIELD } from "@/lib/mcp/via-claude";
import { logCreatedViaConnector } from "@/lib/mcp/created-via";
import { normalizeInstant, optLimit, optString, type ToolArgs } from "@/lib/mcp/tool-defs";
import {
  activityTypeArg,
  contactChannelArg,
  contactRoleArg,
  CUSTOMERS_DEFAULT,
  CUSTOMERS_MAX,
  chooseSpaceMessage,
  customerRefArg,
  customerWritePlan,
  dealRefArg,
  dealWritePlan,
  mcpLogText,
  noCrmViewMessage,
  pickByName,
  pickPerson,
  projectJustCreated,
  sent,
  textOrNull,
  ymdOrNull,
  type CustomerWritePlan,
  type DealWritePlan,
  type PersonOption,
} from "@/lib/mcp/crm-model";
import { ToolInputError } from "@/lib/mcp/tool-error";
import { CLIENTS_SPACE_MSG } from "@/lib/crm/clients-space-model";
import { findClientsSpaceId } from "@/lib/crm/clients-space-server";
import { createCustomer, getCustomers, updateCustomer } from "@/actions/crm";
import { getCustomer360 } from "@/actions/crm-customer-360";
import { loadCustomerOverview } from "@/lib/crm/customer-overview";
import { customerOverviewDto } from "@/lib/crm/customer-overview-model";
import { createCustomerContact, getCustomerContacts, getCustomerInfo, type CustomerContactItem } from "@/actions/crm-customer-info";
import { createCustomerActivity, getCustomerActivities } from "@/actions/crm-customer-activities";
import { getCustomerDealTab } from "@/actions/crm-deals";
import { getCustomerWork } from "@/actions/crm-customer-work";
import { getCustomerProfile, updateCustomerProfile } from "@/actions/crm-customer-profile";
import { createWorkItem, updateWorkItem } from "@/actions/work-items";

// Xử lý công cụ CRM của connector MCP (OGS-77 — khai ở crm-model.ts, docs/MCP.md). Chạy TRONG runAsMcpUser như tools.ts: mọi ghi / đọc
// gọi lại ĐÚNG server action của Web (createCustomer / updateCustomer: mã CUS, chặn trùng tên, kiểm Active, ẩn hoá đơn; createCustomerContact;
// createCustomerActivity; createWorkItem / updateWorkItem → dealCreatePlan / dealUpdatePatch: mã DEAL, stage mặc định, luật Lost) dưới quyền
// người đã kết nối. File này chỉ: chọn space (G1), đổi mã / tên danh mục / username → id, gọt dữ liệu, ghi 1 dòng lịch sử "qua Claude/MCP"
// (G2). Không xoá; không hợp đồng / hoá đơn. Won lần đầu: updateWorkItem tự tạo dự án PRJ (OGS-142) — công cụ chỉ chuyển project_pic /
// project_start_date và báo project_created.

type Handler = (session: AuthSession, args: ToolArgs) => Promise<unknown>;
type Space = { id: string; key: string; name: string };

const SPACE_KEY = /^[A-Za-z][A-Za-z0-9]{0,9}$/;
const ACTIVITIES_SHOWN = 5;
const DUE_TASKS_SHOWN = 10;
const CLOSED_TASK = new Set(["DONE", "CANCELLED"]);

const osUrl = (path: string): string => absoluteUrl(process.env.MCP_PUBLIC_URL || process.env.NEXTAUTH_URL, path);
const customerUrl = (spaceId: string, customerId: string) => osUrl(`/spaces/${spaceId}/customers/${customerId}`);
const dealUrl = (spaceId: string, customerId: string | null, dealId: string) =>
  customerId ? osUrl(`/spaces/${spaceId}/customers/${customerId}?tab=deals&deal=${dealId}`) : osUrl(`/spaces/${spaceId}/work-items/${dealId}`);
const ymd = (d: Date | string | null | undefined): string | null => (d ? new Date(d).toISOString().slice(0, 10) : null);

// ---------- Space CRM (G1) + quyền xem (G5) ----------

/** Space CRM người dùng vào được (thành viên; Admin hệ thống = mọi space CRM). */
async function crmSpaces(session: AuthSession): Promise<Space[]> {
  const readable = await listReadableSpaceIds(session);
  return db.space.findMany({
    where: { type: "CRM", ...(readable === "ALL" ? {} : { id: { in: readable } }) },
    select: { id: true, key: true, name: true },
    orderBy: { key: "asc" },
  });
}

/** Quyền xem khách của space = đúng luật Web (requireSales: thành viên space CRM / Admin). Không được → câu G5, không dữ liệu. */
async function assertCrmView(space: Space): Promise<void> {
  try {
    await requireSales(space.id);
  } catch (err) {
    if (err instanceof ActionError) throw new ToolInputError(noCrmViewMessage(space.key));
    throw err;
  }
}

/** Space theo mã model gửi — không có / không vào được → cùng 1 câu (không lộ space có thật). */
async function spaceByKeyArg(session: AuthSession, raw: string): Promise<Space> {
  if (!SPACE_KEY.test(raw)) throw new ToolInputError(`Mã space "${raw}" không hợp lệ (vd CRM)`);
  const key = raw.toUpperCase();
  const readable = await listReadableSpaceIds(session);
  const space = await db.space.findUnique({ where: { key }, select: { id: true, key: true, name: true, type: true } });
  if (!space || (readable !== "ALL" && !readable.includes(space.id))) throw new ToolInputError(noCrmViewMessage(key));
  if (space.type !== "CRM") throw new ToolInputError(`Space ${key} không phải space CRM`);
  const out = { id: space.id, key: space.key, name: space.name };
  await assertCrmView(out);
  return out;
}

/** Space để TẠO / TÌM (G1): có `space` → space đó; không có → 1 space CRM thì dùng luôn, nhiều → báo danh sách mã, 0 → không quyền. */
async function pickSpace(session: AuthSession, args: ToolArgs): Promise<Space> {
  const raw = optString(args, "space", 20);
  if (raw) return spaceByKeyArg(session, raw);
  const spaces = await crmSpaces(session);
  if (spaces.length === 0) throw new ToolInputError(noCrmViewMessage(null));
  if (spaces.length > 1) throw new ToolInputError(chooseSpaceMessage(spaces.map((s) => s.key)));
  await assertCrmView(spaces[0]);
  return spaces[0];
}

/**
 * OGS-383 — space để TẠO KHÁCH: luôn là space Clients (mã CLIENTS_SPACE_KEY). Không gửi `space` → Clients; gửi mã khác (vd FIN) → câu
 * CLIENTS_SPACE_MSG.wrongSpace; chưa có space Clients → CLIENTS_SPACE_MSG.noSpace. Không vào được Clients → câu G5 như cũ.
 */
async function customerCreateSpaceOf(session: AuthSession, args: ToolArgs): Promise<Space> {
  const raw = optString(args, "space", 20);
  const clientsId = await findClientsSpaceId();
  const clients = clientsId ? await db.space.findUnique({ where: { id: clientsId }, select: { key: true } }) : null;
  if (!clients) throw new ToolInputError(CLIENTS_SPACE_MSG.noSpace);
  if (raw && raw.trim().toUpperCase() !== clients.key.toUpperCase()) throw new ToolInputError(CLIENTS_SPACE_MSG.wrongSpace);
  return spaceByKeyArg(session, clients.key);
}

/** Space để TRA THEO MÃ: có `space` → space đó; không có → mọi space CRM (mã trùng ở nhiều space → báo danh sách mã để hỏi lại). */
async function lookupSpaces(session: AuthSession, args: ToolArgs): Promise<Space[]> {
  const raw = optString(args, "space", 20);
  if (raw) return [await spaceByKeyArg(session, raw)];
  const spaces = await crmSpaces(session);
  if (spaces.length === 0) throw new ToolInputError(noCrmViewMessage(null));
  return spaces;
}

// ---------- Khách / deal theo mã ----------

type CustomerHit = { id: string; spaceId: string; code: string | null; name: string; space: Space };

async function findCustomer(session: AuthSession, args: ToolArgs): Promise<CustomerHit> {
  const ref = customerRefArg(args);
  const spaces = await lookupSpaces(session, args);
  const rows = await db.crmCustomer.findMany({
    where: {
      spaceId: { in: spaces.map((s) => s.id) },
      // OGS-93: chỉ id / mã khách (bỏ tìm theo Mã cũ).
      OR: [{ id: ref }, { code: { equals: ref, mode: "insensitive" } }],
      // OGS-174: khách ngoài phạm vi xem theo vai trò (team khác / People) → như không có.
      AND: [customerViewWhere(session.user.workScope)],
    },
    select: { id: true, spaceId: true, code: true, name: true },
    take: 20,
  });
  const hits = rows;
  const where = spaces.length === 1 ? ` ở space ${spaces[0].key}` : "";
  if (hits.length === 0) throw new ToolInputError(`Không có khách "${ref}"${where} (tìm bằng search_customers)`);
  const hitSpaces = [...new Set(hits.map((h) => h.spaceId))];
  if (hitSpaces.length > 1) {
    throw new ToolInputError(`Có khách "${ref}" ở nhiều space CRM: ${spaces.filter((s) => hitSpaces.includes(s.id)).map((s) => s.key).join(", ")}. Hỏi người dùng rồi gọi lại với space.`);
  }
  const hit = hits[0];
  const space = spaces.find((s) => s.id === hit.spaceId)!;
  await assertCrmView(space);
  return { ...hit, space };
}

const DEAL_SELECT = {
  id: true,
  handoverProject: { select: { id: true, name: true, projectCode: true, spaceId: true } },
  title: true,
  dealCode: true,
  taskNumber: true,
  spaceId: true,
  customerId: true,
  status: true,
  dealValue: true,
  currency: true,
  expectedCloseDate: true,
  followUpDate: true,
  nextAction: true,
  lossReason: true,
  handoverProjectId: true,
  space: { select: { key: true } },
  customer: { select: { code: true, name: true } },
  stage: { select: { name: true, phase: true } },
  serviceCategory: { select: { name: true } },
  assignee: { select: { name: true, username: true } },
} as const;

type DealHit = { id: string; space: Space };

async function findDeal(session: AuthSession, args: ToolArgs): Promise<DealHit> {
  const ref = dealRefArg(args.deal);
  const spaces = await lookupSpaces(session, args);
  const refWhere =
    ref.kind === "dealCode" ? { dealCode: ref.code } : ref.kind === "taskKey" ? { space: { key: ref.spaceKey }, taskNumber: ref.number } : { id: ref.id };
  // Deal người dùng xem được (security level như trang việc) trong space CRM của họ.
  const rows = await db.workItem.findMany({
    where: { AND: [readableWorkItemWhere(session), { spaceId: { in: spaces.map((s) => s.id) }, workItemType: { name: "Deal" } }, refWhere] },
    select: { id: true, spaceId: true },
    take: 10,
  });
  const label = typeof args.deal === "string" ? args.deal.trim() : "";
  if (rows.length === 0) throw new ToolInputError(`Không có deal "${label}"${spaces.length === 1 ? ` ở space ${spaces[0].key}` : ""} hoặc bạn không xem được`);
  if (rows.length > 1) {
    const keys = spaces.filter((s) => rows.some((r) => r.spaceId === s.id)).map((s) => s.key);
    throw new ToolInputError(`Có deal "${label}" ở nhiều space CRM: ${keys.join(", ")}. Hỏi người dùng rồi gọi lại với space.`);
  }
  const space = spaces.find((s) => s.id === rows[0].spaceId)!;
  await assertCrmView(space);
  return { id: rows[0].id, space };
}

async function dealView(id: string) {
  const d = await db.workItem.findUnique({ where: { id }, select: DEAL_SELECT });
  if (!d) throw new ToolInputError("Deal không còn");
  const status = dealOutcome(d.status, d.stage?.name, d.stage?.phase);
  return {
    raw: d,
    status,
    view: {
      code: d.dealCode,
      task_key: d.space && d.taskNumber ? `${d.space.key}-${d.taskNumber}` : null,
      title: d.title,
      customer: d.customer ? { code: d.customer.code, name: d.customer.name } : null,
      stage: d.stage?.name ?? null,
      deal_status: DEAL_STATUS_LABEL[status],
      value: d.dealValue,
      currency: d.currency || "VND",
      service_category: d.serviceCategory?.name ?? null,
      pic: d.assignee ? { username: d.assignee.username, name: d.assignee.name } : null,
      expected_close_date: ymd(d.expectedCloseDate),
      follow_up_date: ymd(d.followUpDate),
      next_action: d.nextAction,
      loss_reason: d.lossReason,
      url: dealUrl(d.spaceId ?? "", d.customerId, d.id),
    },
  };
}

// ---------- Danh mục / người (tên → id) ----------

const ACTIVE_ITEM = { select: { id: true, name: true }, orderBy: [{ order: "asc" as const }, { name: "asc" as const }] };

async function spaceMembers(spaceId: string): Promise<PersonOption[]> {
  const rows = await db.spaceMember.findMany({
    where: { spaceId, user: { locked: false, ...chatPeopleWhere() } },
    orderBy: { user: { name: "asc" } },
    take: 300,
    select: { user: { select: { id: true, username: true, name: true } } },
  });
  return rows.map((r) => r.user);
}

/** Username / tên danh mục của khách → id (null = xoá). Tên sai → ToolInputError kèm danh sách tên đúng. */
async function customerRefIds(spaceId: string, refs: CustomerWritePlan["refs"]): Promise<Record<string, string | null>> {
  const out: Record<string, string | null> = {};
  if (refs.pic !== undefined) out.ownerId = refs.pic === null ? null : pickPerson("PIC", refs.pic, await spaceMembers(spaceId)).id;
  if (refs.industry !== undefined) {
    out.industryId = refs.industry === null ? null : pickByName("Ngành", refs.industry, await db.crmIndustry.findMany({ where: { spaceId, active: true }, ...ACTIVE_ITEM })).id;
  }
  if (refs.lead_source !== undefined) {
    out.leadSourceId =
      refs.lead_source === null ? null : pickByName("Nguồn lead", refs.lead_source, await db.crmLeadSource.findMany({ where: { spaceId, active: true }, ...ACTIVE_ITEM })).id;
  }
  if (refs.partner !== undefined) {
    out.partnerId =
      refs.partner === null
        ? null
        : pickByName("Đối tác", refs.partner, await db.crmPartner.findMany({ where: { spaceId }, select: { id: true, name: true }, orderBy: { name: "asc" } })).id;
  }
  if (refs.profile_status) {
    out.profileStatusId = pickByName("Trạng thái hồ sơ", refs.profile_status, await db.crmProfileStatus.findMany({ where: { spaceId, active: true }, ...ACTIVE_ITEM })).id;
  }
  return out;
}

/** Stage / Service Category / Deal Source / PIC của deal → id. */
async function dealRefIds(spaceId: string, refs: DealWritePlan["refs"]): Promise<Record<string, string | null>> {
  const out: Record<string, string | null> = {};
  if (refs.stage) {
    const stages = await db.crmPipelineStage.findMany({ where: { spaceId }, select: { id: true, name: true }, orderBy: [{ order: "asc" }, { id: "asc" }] });
    out.stageId = pickByName("Stage", refs.stage, stages).id;
  }
  if (refs.service_category !== undefined) {
    out.serviceCategoryId =
      refs.service_category === null
        ? null
        : pickByName("Service Category", refs.service_category, await db.crmServiceCategory.findMany({ where: { spaceId, active: true }, ...ACTIVE_ITEM })).id;
  }
  if (refs.deal_source !== undefined) {
    out.leadSourceId =
      refs.deal_source === null ? null : pickByName("Deal Source", refs.deal_source, await db.crmLeadSource.findMany({ where: { spaceId, active: true }, ...ACTIVE_ITEM })).id;
  }
  if (refs.pic !== undefined) out.assigneeId = refs.pic === null ? null : pickPerson("PIC", refs.pic, await spaceMembers(spaceId)).id;
  return out;
}

// ---------- Lịch sử "qua Claude/MCP" (G2) — lỗi ghi lịch sử không làm hỏng thao tác đã xong ----------

async function logCustomer(customerId: string, userId: string, text: string): Promise<void> {
  try {
    await db.customerChangeLog.create({ data: { customerId, field: VIA_CLAUDE_FIELD, newValue: text, userId } });
  } catch (err) {
    console.error("[mcp] không ghi được lịch sử khách qua Claude", err);
  }
}

async function logDeal(workItemId: string, userId: string, text: string): Promise<void> {
  try {
    await db.taskActivity.create({ data: { workItemId, userId, field: VIA_CLAUDE_FIELD, newValue: text } });
  } catch (err) {
    console.error("[mcp] không ghi được lịch sử deal qua Claude", err);
  }
}

// ---------- Gọt dữ liệu ----------

async function customerBrief(id: string) {
  const c = await db.crmCustomer.findUnique({
    where: { id },
    select: {
      id: true,
      spaceId: true,
      code: true,
      name: true,
      legalEntity: true,
      owner: { select: { name: true, username: true } },
      profileStatus: { select: { name: true } },
      industry: { select: { name: true } },
      leadSource: { select: { name: true } },
    },
  });
  if (!c) throw new ToolInputError("Khách không còn");
  return {
    code: c.code,
    name: c.name,
    pic: c.owner ? { username: c.owner.username, name: c.owner.name } : null,
    profile_status: c.profileStatus?.name ?? null,
    industry: c.industry?.name ?? null,
    lead_source: c.leadSource?.name ?? null,
    legal_entity: c.legalEntity,
    url: customerUrl(c.spaceId, c.id),
  };
}

const contactView = (c: CustomerContactItem) => ({
  full_name: c.fullName,
  job_title: c.title,
  company: c.company,
  role: c.role ? contactRoleLabel(c.role) : null,
  email: c.email,
  phone: c.phone,
  channel: c.channel ? contactChannelLabel(c.channel) : null,
  is_primary: c.isPrimary,
  is_active: c.isActive,
});

/** Ghi tỉnh / quốc gia (khối Hồ sơ của Web). Lỗi → câu báo nói rõ phần trước đã lưu. */
async function writeProfile(customerId: string, profile: Record<string, string | null>, done: string): Promise<void> {
  if (Object.keys(profile).length === 0) return;
  try {
    await updateCustomerProfile(customerId, profile);
  } catch (err) {
    if (!(err instanceof ActionError)) throw err;
    throw new ToolInputError(`${done}, nhưng chưa lưu được tỉnh / quốc gia: ${err.message}`);
  }
}

// ---------- Công cụ ----------

export const CRM_HANDLERS: Record<string, Handler> = {
  search_customers: async (session, args) => {
    const space = await pickSpace(session, args);
    const statusName = optString(args, "profile_status", 100);
    const picArg = optString(args, "pic", 100);
    const [rows, statuses, industries, picId] = await Promise.all([
      getCustomers(space.id, { search: optString(args, "q", 200) }),
      db.crmProfileStatus.findMany({ where: { spaceId: space.id }, select: { id: true, name: true, active: true } }),
      db.crmIndustry.findMany({ where: { spaceId: space.id }, select: { id: true, name: true } }),
      picArg && picArg.toLowerCase() !== "none" ? spaceMembers(space.id).then((m) => pickPerson("PIC", picArg, m).id) : Promise.resolve(null),
    ]);
    const statusId = statusName ? pickByName("Trạng thái hồ sơ", statusName, statuses.filter((s) => s.active)).id : null;
    const noPic = picArg?.toLowerCase() === "none";
    const statusOf = new Map(statuses.map((s) => [s.id, s.name]));
    const industryOf = new Map(industries.map((i) => [i.id, i.name]));
    const filtered = rows.filter(
      (c) => (!statusId || c.profileStatusId === statusId) && (!noPic || !c.ownerId) && (!picId || c.ownerId === picId),
    );
    const limit = optLimit(args, CUSTOMERS_DEFAULT, CUSTOMERS_MAX);
    return {
      space: space.key,
      count: filtered.length,
      shown: Math.min(limit, filtered.length),
      customers: filtered.slice(0, limit).map((c) => ({
        code: c.code,
        name: c.name,
        company: c.company,
        pic: c.owner?.name ?? null,
        profile_status: c.profileStatusId ? (statusOf.get(c.profileStatusId) ?? null) : null,
        industry: c.industryId ? (industryOf.get(c.industryId) ?? null) : null,
        lead_source: c.leadSource?.name ?? null,
        url: customerUrl(space.id, c.id),
      })),
    };
  },

  get_customer: async (session, args) => {
    const c = await findCustomer(session, args);
    const [summary, info, contacts, deals, work, activities, profile, overview] = await Promise.all([
      getCustomer360(c.spaceId, c.id),
      getCustomerInfo(c.spaceId, c.id),
      getCustomerContacts(c.spaceId, c.id),
      getCustomerDealTab(c.spaceId, c.id),
      getCustomerWork(c.spaceId, c.id),
      getCustomerActivities({ customerId: c.id }),
      getCustomerProfile(c.spaceId, c.id),
      // OGS-170: số tiền của khách — loader chung với trang Overview; không có quyền money.collected.view → không có received / outstanding / budget.
      loadCustomerOverview(session, c.id, c.spaceId),
    ]);
    if (!summary) throw new ToolInputError(`Không có khách "${customerRefArg(args)}"`);
    const s = summary.customer;
    const now = Date.now();
    return {
      space: c.space.key,
      code: s.code,
      name: s.name,
      url: customerUrl(c.spaceId, c.id),
      pic: s.owner?.name ?? null,
      profile_status: s.profileStatus?.name ?? null,
      industry: s.industry?.name ?? null,
      lead_source: s.leadSource?.name ?? null,
      customer_group: s.customerGroup?.name ?? null,
      company: s.company,
      email: s.email,
      phone: s.phone,
      address: s.address,
      province: profile?.province ?? null,
      country: profile?.country ?? null,
      tags: s.tags,
      notes: s.notes,
      legal_entity: info.legalEntity,
      brand: info.brand,
      website: info.website,
      partner: info.partner?.name ?? null,
      contact_unknown_reason: info.contactUnknownReason,
      created_by: info.createdBy?.name ?? null,
      created_at: info.createdAt,
      // 3 trường hoá đơn: getCustomerInfo chỉ trả khi có "customer.billing.view" — không quyền thì KHÔNG có khoá này.
      ...(info.canViewBilling && info.billing
        ? { billing: { tax_code: info.billing.taxCode, invoice_name: info.billing.invoiceName, billing_address: info.billing.billingAddress } }
        : {}),
      deal_counts: { open: summary.metrics.deals.OPEN, won: summary.metrics.deals.WON, lost: summary.metrics.deals.LOST },
      expected_open_value: summary.metrics.expectedOpen,
      money: customerOverviewDto(overview).totals,
      last_interaction_at: summary.metrics.lastInteractionAt,
      contacts: contacts.map(contactView),
      open_deals: deals.deals
        .filter((d) => d.status === "OPEN")
        .map((d) => ({
          code: d.code,
          title: d.title,
          stage: d.stage?.name ?? null,
          value: d.value,
          currency: d.currency,
          pic: d.owner?.name ?? null,
          expected_close_date: d.expectedCloseDate,
          follow_up_date: d.followUpDate,
          next_action: d.nextAction,
          url: dealUrl(c.spaceId, c.id, d.id),
        })),
      projects: work.projects.map((p) => ({ name: p.name, space: p.spaceName, status: p.status, pic: p.owner?.name ?? null, nearest_due: p.nearestDue })),
      due_tasks: work.tasks
        .filter((t) => t.due && !CLOSED_TASK.has(t.status))
        .sort((a, b) => (a.due! < b.due! ? -1 : 1))
        .slice(0, DUE_TASKS_SHOWN)
        .map((t) => ({ code: t.code, title: t.title, status: t.status, assignee: t.assignee?.name ?? null, due: t.due, overdue: Date.parse(t.due!) < now })),
      recent_activities: activities.items.slice(0, ACTIVITIES_SHOWN).map((a) => ({
        type: a.type,
        at: a.occurredAt,
        title: a.title,
        summary: a.note,
        by: a.createdBy.name,
      })),
    };
  },

  create_customer: async (session, args) => {
    // OGS-383: khách chỉ tạo trong space Clients — không gửi `space` → space Clients; gửi space khác (vd FIN) → báo lỗi, không tạo.
    const space = await customerCreateSpaceOf(session, args);
    const plan = customerWritePlan(args, "create");
    const ids = await customerRefIds(space.id, plan.refs);
    // createCustomer: quyền "Tạo khách hàng", mã CUS trong transaction, chặn trùng tên ("Đã có khách tên này: CUS012 – Nexhub"), luật Active.
    const created = await createCustomer({ ...plan.text, ...ids, spaceId: space.id } as Parameters<typeof createCustomer>[0]);
    await logCustomer(created.id, session.user.id, mcpLogText("Tạo khách"));
    await writeProfile(created.id, plan.profile, `Đã tạo khách ${created.code ?? ""} – ${created.name}`.trim());
    const customer = await customerBrief(created.id);
    return { ok: true, message: `Đã tạo khách ${customer.code} – ${customer.name}`, customer };
  },

  update_customer: async (session, args) => {
    const c = await findCustomer(session, args);
    const plan = customerWritePlan(args, "update");
    if (plan.keys.length === 0) throw new ToolInputError("Chưa có trường nào để sửa");
    const data = { ...plan.text, ...(await customerRefIds(c.spaceId, plan.refs)) };
    // updateCustomer: quyền sửa khách đó / đổi PIC, chặn trùng tên, setCustomerStatus (luật đổi trạng thái OGS-394 / Đã hủy thiếu lý do → lỗi, không lưu gì).
    if (Object.keys(data).length > 0) await updateCustomer(c.id, data);
    await writeProfile(c.id, plan.profile, Object.keys(data).length > 0 ? `Đã lưu các trường khác của ${c.code ?? c.name}` : `Chưa lưu gì cho ${c.code ?? c.name}`);
    await logCustomer(c.id, session.user.id, mcpLogText("Sửa", plan.keys));
    const customer = await customerBrief(c.id);
    return { ok: true, message: `Đã sửa khách ${customer.code} – ${customer.name}`, customer };
  },

  add_customer_contact: async (session, args) => {
    const c = await findCustomer(session, args);
    const fullName = textOrNull(args, "full_name", 200);
    if (!fullName) throw new ToolInputError(`Thiếu "full_name"`);
    const list = await createCustomerContact(c.id, {
      fullName,
      title: textOrNull(args, "job_title", 200) ?? null,
      company: textOrNull(args, "company", 200) ?? null,
      role: sent(args, "role") ? contactRoleArg(args.role) : null,
      email: textOrNull(args, "email", 200) ?? null,
      phone: textOrNull(args, "phone", 50) ?? null,
      channel: sent(args, "channel") ? contactChannelArg(args.channel) : null,
      isPrimary: args.is_primary === true,
    });
    await logCustomer(c.id, session.user.id, mcpLogText(`Thêm đầu mối ${fullName}`));
    return { ok: true, message: `Đã thêm đầu mối ${fullName} cho ${c.code ?? c.name}`, customer: c.code, url: customerUrl(c.spaceId, c.id), contacts: list.map(contactView) };
  },

  add_customer_activity: async (session, args) => {
    const c = await findCustomer(session, args);
    const type = activityTypeArg(args.type);
    const at = optString(args, "at", 40);
    const title = textOrNull(args, "title", 200) ?? null;
    const note = textOrNull(args, "summary", 5_000) ?? null;
    if (!title && !note) throw new ToolInputError(`Cần "title" hoặc "summary"`);
    let dealId: string | null = null;
    if (sent(args, "deal")) {
      const deal = await findDeal(session, { deal: args.deal, space: c.space.key });
      dealId = deal.id;
    }
    // createCustomerActivity: quyền sửa khách đó, deal cùng space + xem được, người tạo = người dùng.
    const item = await createCustomerActivity({ customerId: c.id, type, title, note, dealId, ...(at ? { occurredAt: normalizeInstant(at, "at") } : {}) });
    await logCustomer(c.id, session.user.id, mcpLogText("Ghi hoạt động"));
    return {
      ok: true,
      message: `Đã ghi hoạt động cho ${c.code ?? c.name}`,
      activity: { type: item.type, at: item.occurredAt, title: item.title, summary: item.note, by: item.createdBy.name },
      url: customerUrl(c.spaceId, c.id),
    };
  },

  create_deal: async (session, args) => {
    const c = await findCustomer(session, args);
    const plan = dealWritePlan(args);
    const tab = await getCustomerDealTab(c.spaceId, c.id);
    if (!tab.dealTypeId) throw new ToolInputError(`Space ${c.space.key} chưa có loại việc "Deal" — thêm trên web trước`);
    const ids = await dealRefIds(c.spaceId, plan.refs);
    // createWorkItem (như nút Thêm deal ở tab Deal): quyền tạo work item, mã DEAL, stage mặc định = stage đầu, luật Lost, người tạo = người dùng.
    const item = await createWorkItem({
      ...plan.fields,
      ...ids,
      spaceId: c.spaceId,
      typeId: tab.dealTypeId,
      customerId: c.id,
    } as Parameters<typeof createWorkItem>[0]);
    await logDeal(item.id, session.user.id, mcpLogText("Tạo deal"));
    await logCreatedViaConnector(item.id, session.user.id);
    const { view } = await dealView(item.id);
    return { ok: true, message: `Đã tạo deal ${view.code ?? view.task_key} – ${view.title} (stage ${view.stage ?? "—"}, ${view.deal_status})`, deal: view };
  },

  update_deal: async (session, args) => {
    const hit = await findDeal(session, args);
    const plan = dealWritePlan(args);
    if (plan.keys.length === 0) throw new ToolInputError("Chưa có trường nào để sửa");
    const before = await dealView(hit.id);
    const ids = await dealRefIds(hit.space.id, plan.refs);
    // OGS-142: PIC + ngày bắt đầu của dự án tự tạo khi deal sang Won lần đầu (không gửi → người phụ trách khách / hôm nay).
    const projectPic = textOrNull(args, "project_pic", 200);
    const projectStart = ymdOrNull(args, "project_start_date");
    const wonProject = {
      ...(projectPic ? { ownerId: pickPerson("project_pic", projectPic, await spaceMembers(hit.space.id)).id } : {}),
      ...(projectStart ? { startDate: projectStart } : {}),
    };
    // updateWorkItem: quyền sửa deal, dealUpdatePatch (Lost bắt buộc lý do, Service Category cùng space), mốc Won / Lost, lịch sử stage,
    // Won lần đầu → tạo dự án PRJ cùng giao dịch.
    await updateWorkItem(hit.id, { ...plan.fields, ...ids, ...(Object.keys(wonProject).length ? { wonProject } : {}) });
    await logDeal(hit.id, session.user.id, mcpLogText("Sửa", plan.keys));
    const after = await dealView(hit.id);
    const created = projectJustCreated(before.raw.handoverProjectId, after.raw.handoverProjectId) ? after.raw.handoverProject : null;
    return {
      ok: true,
      message: `Đã sửa deal ${after.view.code ?? after.view.task_key} – ${after.view.title} (stage ${after.view.stage ?? "—"}, ${after.view.deal_status})${
        created ? ` — đã tạo dự án ${created.projectCode ?? created.name}` : ""
      }`,
      deal: after.view,
      ...(created
        ? { project_created: { code: created.projectCode, name: created.name, url: osUrl(`/spaces/${created.spaceId}/projects/${created.id}`) } }
        : {}),
    };
  },
};
