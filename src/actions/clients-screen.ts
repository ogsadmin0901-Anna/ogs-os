"use server";

import { revalidatePath } from "next/cache";
import { ActionError } from "@/lib/action-error";
import { requireAuth } from "@/lib/require-auth";
import { assertSpaceAccess } from "@/lib/authz";
import { isId } from "@/lib/ids";
import { R2_PUBLIC_URL } from "@/lib/r2";
import { createCustomer, updateCustomer } from "@/actions/crm";
import { CUSTOMER_NOT_FOUND, loadCustomerAccess } from "@/lib/crm/customer-access";
import { CLIENT_INFO_MSG, clientInfoPatch, type ClientInfoDraft } from "@/lib/crm/clients-info-model";
import { db } from "@/lib/db";
import { applyTemplate } from "@/actions/process-templates";
import { MSG as APPLY_MODEL_MSG } from "@/lib/process-templates/apply-model";
import { CLIENT_APPLY_MSG, isClientsWorkWriter } from "@/lib/crm/clients-screen-model";
import { GROWTH_SOURCE_LABEL, isGrowthSource, templateGrowthSource, type GrowthSource } from "@/lib/crm/growth-source-model";
import { contactInputSchema } from "@/lib/crm/customer-info-model";
import { parseInput } from "@/lib/validations/goal";
import {
  CLIENT_STATUS_MSG,
  STATUS_RULE_MSG,
  canCreateClient,
  isClientStatus,
  isStatusCeo,
  isStatusStripCell,
  type ClientStatusValue,
} from "@/lib/crm/client-status-model";
import { setCustomerStatus } from "@/lib/crm/customer-status-db";
import { CLIENT_LIST_MSG } from "@/lib/crm/clients-list-model";
import { CLIENT_API_MSG } from "@/lib/crm/clients-api-model";
import { createClientBrand, createClientContact } from "@/lib/crm/clients-server";
import { cleanBrandName } from "@/lib/tasks/task-area-model";
import {
  CLIENT_CREATE_MSG,
  cleanBrandLogoUrl,
  contactPayloads,
  createClientProblem,
  normalizeChannels,
  paymentTermDays,
  type ContactDraft,
} from "@/lib/crm/clients-create-model";
import { createClientStudio, loadClientStudioForm } from "@/lib/crm/client-studio-server";
import { resolveCustomerCreateSpaceId } from "@/lib/crm/clients-space-server";
import type { ClientStudioDraft, ClientStudioFormData, ClientStudioResult } from "@/lib/crm/client-studio-model";

/** Dữ liệu gửi lên từ form Tạo khách (drawer). */
export type ClientStudioInput = ClientStudioDraft & { idempotencyKey: string; confirmDuplicateTaxCode?: boolean };

// OGS-247 — thao tác ghi của màn Khách hàng V6.3. Mọi luật kiểm Ở MÁY CHỦ (giao diện chỉ ẩn nút):
//  - Tạo khách (W24), tạo Nhãn hàng (W19): chỉ CEO và Commercial Manager (canCreateClient — Finance, Staff, People, bot bị chặn), khách / nhãn
//    tạo trong space Clients người gọi là thành viên. Lõi dùng chung với API /api/v1/clients (createCustomer: mã CUS cấp trong transaction,
//    trạng thái Đang chào dịch vụ, chặn trùng tên; createClientBrand: chặn trùng tên nhãn, Ngành / PIC phải thuộc space khách).

const str = (v: unknown, max = 2000): string => (typeof v === "string" ? v.trim().slice(0, max) : "");

function assertCanCreate(session: Awaited<ReturnType<typeof requireAuth>>): void {
  if (!canCreateClient(session.user.workScope, session.user.role === "SYSTEM")) throw new ActionError(CLIENT_STATUS_MSG.createDenied);
}

export interface CreateClientInput {
  name: string;
  picId: string;
  brandName: string;
  industryId: string;
  channels: string[];
  legalEntity: string;
  taxCode: string;
  address: string;
  billingEmail: string;
  paymentTerm: string;
  contacts: ContactDraft[];
}

/**
 * Lưu form Tạo khách hàng. Kiểm hết dữ liệu (tên, đầu mối, nhãn đầu tiên) TRƯỚC khi tạo khách để không còn khách tạo dở. Khách → nhãn đầu
 * tiên (nếu có tên) → đầu mối. Trả mã CUS OS đã cấp.
 */
export async function createClientFromScreen(spaceId: string, input: CreateClientInput): Promise<{ id: string; code: string | null }> {
  const session = await requireAuth();
  assertCanCreate(session);
  // OGS-383: khách chỉ tạo trong space Clients (createCustomer cũng kiểm lại).
  const sid = await assertSpaceAccess(session, await resolveCustomerCreateSpaceId(spaceId), "read");
  const raw = (typeof input === "object" && input !== null ? input : {}) as Partial<CreateClientInput>;
  const contacts = Array.isArray(raw.contacts) ? (raw.contacts as ContactDraft[]) : [];
  const channels = Array.isArray(raw.channels) ? raw.channels : [];
  const problem = createClientProblem({ name: str(raw.name), paymentTerm: str(raw.paymentTerm), channels, contacts });
  if (problem) throw new ActionError(problem.message);
  const contactRows = contactPayloads(contacts);
  if (!contactRows.ok) throw new ActionError(contactRows.error);
  const parsedContacts = contactRows.value.map((c) => parseInput(contactInputSchema, c));
  const brandName = str(raw.brandName, 500);
  const brand = brandName ? cleanBrandName(brandName) : null;
  if (brand && "error" in brand) throw new ActionError(brand.error);
  const industryId = str(raw.industryId, 40) || undefined;
  const picId = str(raw.picId, 40) || undefined;

  const created = await createCustomer({
    spaceId: sid,
    name: str(raw.name, 200),
    ownerId: picId,
    industryId,
    status: "PITCHING",
    legalEntity: str(raw.legalEntity, 300) || undefined,
    taxCode: str(raw.taxCode, 50) || undefined,
    billingAddress: str(raw.address) || undefined,
    billingEmail: str(raw.billingEmail, 200) || null,
    paymentTerm: paymentTermDays(str(raw.paymentTerm)) ?? null,
  });
  if (brand && "name" in brand) {
    await createClientBrand(session, created.id, {
      name: brand.name,
      industryId: industryId ?? null,
      channels: normalizeChannels(channels),
      picId: created.ownerId ?? null,
      logoUrl: null,
    });
  }
  // Đầu mối chính trước (đầu mối chính cũ tự bỏ chính khi thêm đầu mối chính mới).
  for (const c of [...parsedContacts].sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary))) {
    await createClientContact(session, created.id, c);
  }
  revalidatePath(`/spaces/${sid}/customers`);
  return { id: created.id, code: created.code ?? null };
}

// ---------- OGS-367: form Tạo khách hàng của Create Studio V3 (drawer) ----------

/** Dữ liệu form Tạo khách (drawer): Ngành, Nguồn khách, PIC nhận được khách, PIC mặc định, quyền nhãn / hoá đơn. Chỉ CEO / Manager. */
export async function getClientStudioForm(spaceId: string): Promise<ClientStudioFormData> {
  const session = await requireAuth();
  return loadClientStudioForm(session, spaceId);
}

/**
 * Lưu form Tạo khách (drawer). Trả { ok: true, id, code } khi đã lưu (gửi lại cùng idempotencyKey → khách đã tạo, reused = true);
 * { ok: false, duplicateName } khi trùng tên (không tạo); { ok: false, duplicateTaxCode } khi trùng MST mà chưa gửi confirmDuplicateTaxCode.
 */
export async function createClientFromStudio(spaceId: string, input: ClientStudioInput): Promise<ClientStudioResult> {
  const session = await requireAuth();
  const result = await createClientStudio(session, spaceId, input);
  if (result.ok && !result.reused) revalidatePath(`/spaces/${spaceId}/customers`);
  return result;
}

export interface CreateBrandInput {
  customerId: string;
  name: string;
  industryId: string;
  channels: string[];
  picId: string;
  logoUrl: string | null;
}

/**
 * Lưu form Tạo Nhãn hàng (W19). Khách cha bắt buộc, phải thuộc space đang mở và trong phạm vi xem của người gọi (khách ngoài phạm vi = không
 * tồn tại). Logo chỉ nhận ảnh đã tải qua /api/upload-brand-logo cho đúng khách đó.
 */
export async function createBrandFromScreen(spaceId: string, input: CreateBrandInput): Promise<{ id: string; name: string; customerId: string }> {
  const session = await requireAuth();
  assertCanCreate(session);
  const sid = await assertSpaceAccess(session, spaceId, "read");
  const raw = (typeof input === "object" && input !== null ? input : {}) as Partial<CreateBrandInput>;
  const customerId = str(raw.customerId, 40);
  if (!customerId) throw new ActionError(CLIENT_CREATE_MSG.parentRequired);
  if (!isId(customerId)) throw new ActionError(CUSTOMER_NOT_FOUND);
  const access = await loadCustomerAccess(session, customerId);
  if (access.customer.spaceId !== sid) throw new ActionError(CUSTOMER_NOT_FOUND);
  const name = cleanBrandName(raw.name);
  if ("error" in name) throw new ActionError(name.error);
  const channels = Array.isArray(raw.channels) ? raw.channels : [];
  if (normalizeChannels(channels).length !== new Set(channels).size) throw new ActionError(CLIENT_API_MSG.channelsInvalid);
  const logo = cleanBrandLogoUrl(raw.logoUrl, R2_PUBLIC_URL, customerId);
  if ("error" in logo) throw new ActionError(logo.error);
  const brand = await createClientBrand(session, customerId, {
    name: name.name,
    industryId: str(raw.industryId, 40) || null,
    channels: normalizeChannels(channels),
    picId: str(raw.picId, 40) || null,
    logoUrl: logo.value,
  });
  revalidatePath(`/spaces/${sid}/customers`);
  return { id: String(brand.id), name: String(brand.name), customerId };
}

// ---------- Tab Thông tin & Đầu mối: Thêm đầu mối / Sửa thông tin khách (Anna chốt 24/12) ----------

/** Chỉ CEO và Commercial Manager (canCreateClient) sửa thông tin khách / thêm đầu mối — Finance, Staff, bot bị chặn ở máy chủ. */
function assertCanManage(session: Awaited<ReturnType<typeof requireAuth>>): void {
  if (!canCreateClient(session.user.workScope, session.user.role === "SYSTEM")) throw new ActionError(CLIENT_INFO_MSG.manageDenied);
}

/** Khách thuộc space đang mở + trong phạm vi xem (ngoài phạm vi = không tồn tại). */
async function screenCustomer(session: Awaited<ReturnType<typeof requireAuth>>, spaceId: string, customerId: unknown) {
  const sid = await assertSpaceAccess(session, spaceId, "read");
  if (typeof customerId !== "string" || !isId(customerId)) throw new ActionError(CUSTOMER_NOT_FOUND);
  const access = await loadCustomerAccess(session, customerId);
  if (access.customer.spaceId !== sid) throw new ActionError(CUSTOMER_NOT_FOUND);
  return { sid, access };
}

/**
 * Form "+ Thêm đầu mối": 1 cụm đúng các ô của bảng đầu mối (Họ tên, Chức danh, Điện thoại, Email, Vai trò, Zalo, Đầu mối chính). Ghi qua lõi
 * chung với API (createClientContact — quyền sửa khách, đặt chính → chính cũ tự bỏ, ghi Lịch sử thay đổi).
 */
export async function addClientContactFromScreen(spaceId: string, customerId: string, draft: ContactDraft): Promise<void> {
  const session = await requireAuth();
  assertCanManage(session);
  const { sid, access } = await screenCustomer(session, spaceId, customerId);
  const rows = contactPayloads([draft]);
  if (!rows.ok) throw new ActionError(rows.error);
  const payload = rows.value[0];
  if (!payload) throw new ActionError(CLIENT_CREATE_MSG.contactRequired);
  await createClientContact(session, access.customer.id, parseInput(contactInputSchema, payload));
  revalidatePath(`/spaces/${sid}/customers`);
}

/**
 * Form "Sửa thông tin" của tab: Tên khách, Pháp nhân, Mã số thuế, Địa chỉ, Email nhận hóa đơn, Điều khoản thanh toán, PIC phía OGS (Mã CUS
 * không sửa). Ghi qua updateCustomer (quyền sửa / đổi người phụ trách, chặn trùng tên, Lịch sử thay đổi). Mã số thuế / Địa chỉ chỉ ghi khi có
 * quyền xem thông tin hoá đơn.
 */
export async function updateClientInfoFromScreen(spaceId: string, customerId: string, draft: ClientInfoDraft): Promise<void> {
  const session = await requireAuth();
  assertCanManage(session);
  const { sid, access } = await screenCustomer(session, spaceId, customerId);
  const result = clientInfoPatch(draft, access.policy.has("customer.billing.view"));
  if ("error" in result) throw new ActionError(result.error);
  await updateCustomer(access.customer.id, result.patch);
  revalidatePath(`/spaces/${sid}/customers`);
}

// ---------- Đổi trạng thái khách: dải 5 ô Client 360 (OGS-394) · Kanban tab Danh sách (OGS-357) ----------

/**
 * Chọn tay 1 ô trên dải trạng thái (Client 360) / kéo thẻ Kanban sang cột khác (trừ Đã hủy). Luật OGS-394 (máy chủ kiểm ở setCustomerStatus —
 * cùng luật với form Sửa, API, MCP): ai XEM được khách (khách thuộc space đang mở + trong phạm vi xem) chọn được Tạm hoãn / Đã kết thúc (lưu
 * Ngưng hoạt động) với mọi khách và cả 5 ô với khách cũ; 3 ô đầu với khách mới chỉ CEO — người khác nhận câu gợi ý bước cần làm. Không kiểm
 * luật Active cũ. Bot chỉ xem. Ghi Lịch sử thay đổi (kèm "cách đổi" = đổi tay).
 */
export async function changeClientStatusFromStrip(spaceId: string, customerId: string, status: string): Promise<{ status: ClientStatusValue }> {
  const session = await requireAuth();
  const isBot = session.user.role === "SYSTEM";
  if (isBot) throw new ActionError(CLIENT_STATUS_MSG.readOnly);
  if (!isStatusStripCell(status)) throw new ActionError(STATUS_RULE_MSG.stripCellInvalid);
  const { sid, access } = await screenCustomer(session, spaceId, customerId);
  await db.$transaction((tx) =>
    setCustomerStatus(tx, {
      customerId: access.customer.id,
      spaceId: access.customer.spaceId,
      request: { status },
      change: { by: "manual", isCeo: isStatusCeo(session.user.workScope, isBot) },
      userId: session.user.id,
    }),
  );
  revalidatePath(`/spaces/${sid}/customers`);
  return { status };
}

/**
 * Kanban: kéo thẻ sang cột khác / thả vào vùng "Hủy" / nút đổi trạng thái trên điện thoại. Sang Đã hủy giữ luật hủy cũ (OGS-357): chỉ CEO và
 * Quản lý kinh doanh, qua updateCustomer (quyền sửa khách, bắt buộc lý do). Cột khác → cùng luật với dải trạng thái (changeClientStatusFromStrip).
 */
export async function changeClientStatusFromScreen(
  spaceId: string,
  customerId: string,
  status: string,
  cancelReason?: string | null,
): Promise<{ status: ClientStatusValue }> {
  if (!isClientStatus(status)) throw new ActionError(CLIENT_STATUS_MSG.statusInvalid);
  if (status !== "CANCELLED") return changeClientStatusFromStrip(spaceId, customerId, status);
  const session = await requireAuth();
  if (!canCreateClient(session.user.workScope, session.user.role === "SYSTEM")) throw new ActionError(CLIENT_LIST_MSG.statusDenied);
  const { sid, access } = await screenCustomer(session, spaceId, customerId);
  await updateCustomer(access.customer.id, { status, cancelReason: typeof cancelReason === "string" ? cancelReason.slice(0, 2000) : "" });
  revalidatePath(`/spaces/${sid}/customers`);
  return { status };
}

// ---------- Màn Áp mẫu việc (W08) — tab Vận hành thương mại ----------

export interface ApplyFromClientsInput {
  source: GrowthSource;
  versionId: string;
  customerId: string;
  brandId: string;
  projectId: string;
  startDate: string;
  stepIds: string[];
  assignees: Record<string, string | null>;
}

/**
 * Xác nhận áp mẫu (W08): CEO, Tài chính, Quản lý, Staff — bot bị chặn (isClientsWorkWriter; Tài chính được từ Anna 29/12); khách trong phạm vi xem, thuộc space đang mở; mẫu phải thuộc đúng nguồn đang áp.
 * Tạo việc qua applyTemplate (OGS-67 / OGS-215 — dự án của khách, PIC, Epic chung, khoá chống trùng) và gắn Nguồn tăng trưởng cho việc chính.
 * Áp lại cùng nguồn + nhãn + dự án (bước đã có việc) → "Mẫu này đã áp cho dự án này, không tạo trùng.", không tạo gì.
 */
export async function applyTemplateFromClients(spaceId: string, input: ApplyFromClientsInput): Promise<{ created: number }> {
  const session = await requireAuth();
  if (!isClientsWorkWriter(session.user.workScope, session.user.role === "SYSTEM")) throw new ActionError(CLIENT_APPLY_MSG.manageDenied);
  const raw = (typeof input === "object" && input !== null ? input : {}) as Partial<ApplyFromClientsInput>;
  const { access } = await screenCustomer(session, spaceId, raw.customerId);
  if (!isGrowthSource(raw.source)) throw new ActionError(CLIENT_APPLY_MSG.wrongSource);
  const versionId = str(raw.versionId, 64);
  const version = isId(versionId)
    ? await db.processTemplateVersion.findUnique({ where: { id: versionId }, select: { template: { select: { name: true } } } })
    : null;
  if (!version || templateGrowthSource(version.template.name) !== raw.source) throw new ActionError(CLIENT_APPLY_MSG.wrongSource);
  try {
    const result = await applyTemplate({
      versionId,
      projectId: str(raw.projectId, 64),
      customerId: access.customer.id,
      brandId: str(raw.brandId, 64) || null,
      startDate: str(raw.startDate, 10),
      stepIds: Array.isArray(raw.stepIds) ? raw.stepIds.filter((x): x is string => typeof x === "string") : [],
      assignees: typeof raw.assignees === "object" && raw.assignees !== null ? raw.assignees : undefined,
      sourceOfGrowth: GROWTH_SOURCE_LABEL[raw.source],
    });
    revalidatePath(`/spaces/${spaceId}/customers`);
    return { created: result.created };
  } catch (err) {
    if (err instanceof ActionError && (err.message === APPLY_MODEL_MSG.conflict || err.message === APPLY_MODEL_MSG.periodConflict)) {
      throw new ActionError(CLIENT_APPLY_MSG.alreadyApplied);
    }
    throw err;
  }
}
