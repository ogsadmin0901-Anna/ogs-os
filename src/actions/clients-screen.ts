"use server";

import { revalidatePath } from "next/cache";
import { ActionError } from "@/lib/action-error";
import { requireAuth } from "@/lib/require-auth";
import { assertSpaceAccess } from "@/lib/authz";
import { isId } from "@/lib/ids";
import { R2_PUBLIC_URL } from "@/lib/r2";
import { createCustomer } from "@/actions/crm";
import { CUSTOMER_NOT_FOUND, loadCustomerAccess } from "@/lib/crm/customer-access";
import { contactInputSchema } from "@/lib/crm/customer-info-model";
import { parseInput } from "@/lib/validations/goal";
import { CLIENT_STATUS_MSG, canCreateClient } from "@/lib/crm/client-status-model";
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
  const sid = await assertSpaceAccess(session, spaceId, "read");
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
