import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { assertSpaceAccess } from "@/lib/authz";
import type { AuthSession } from "@/lib/require-auth";
import { createCustomer } from "@/actions/crm";
import { resolveCustomerCreateSpaceId } from "@/lib/crm/clients-space-server";
import { loadCustomerPolicy } from "@/lib/crm/customer-access";
import { CLIENT_STATUS_MSG, canCreateClient } from "@/lib/crm/client-status-model";
import { CLIENT_CREATE_MSG } from "@/lib/crm/clients-create-model";
import { loadClientsFormLookups } from "@/lib/crm/clients-screen-server";
import { duplicateNameMessage } from "@/lib/crm/customer-name";
import { findCustomerNameConflict } from "@/lib/crm/customer-name-db";
import { EMAIL_INVALID, PHONE_INVALID, WEBSITE_INVALID, contactInputSchema } from "@/lib/crm/customer-info-model";
import { parseInput } from "@/lib/validations/goal";
import { IDEMPOTENCY_TTL_MS, TASK_AREA_MSG, cleanBrandName, isFreshIdempotency } from "@/lib/tasks/task-area-model";
import { isUniqueViolationError } from "@/lib/finance/finance-idempotency";
import {
  clientIdempotencyStoreKey,
  clientStudioDraftOf,
  clientStudioErrors,
  firstErrorField,
  normalizeTags,
  normalizeTaxCode,
  type ClientStudioDuplicate,
  type ClientStudioErrorCode,
  type ClientStudioFormData,
  type ClientStudioResult,
} from "@/lib/crm/client-studio-model";

// OGS-367 — máy chủ của form Tạo khách hàng (Create Studio V3). Server-only, KHÔNG "use server" (action ở src/actions/clients-screen.ts).
//  - Quyền: canCreateClient (client.create — CEO, Manager; Staff / Finance / People / bot bị chặn) như createClientFromScreen. Nhãn đầu tiên
//    cùng hàm (brand.create cấp cùng bảng quyền — createClientBrand cũng kiểm bằng hàm này).
//  - Lưu qua createCustomer (mã CUS cấp trong transaction, trạng thái Đang chào dịch vụ / Pitching, chặn trùng tên, PIC phải là thành viên
//    space) + móc trong CÙNG transaction: giữ khoá chống trùng, tạo 1 nhãn (customer_brand), 1 đầu mối chính (crm_customer_contact).
//  - Trùng tên → { duplicateName } (form báo dưới ô Tên + link). Trùng MST (chưa xác nhận) → { duplicateTaxCode } (form hỏi Mở khách cũ /
//    Vẫn tạo). confirmDuplicateTaxCode chỉ bỏ qua MST, không bỏ qua trùng tên.
//  - Khoá chống trùng (idempotency_key, khoá "client:<khoá>", cột customer_id): cùng người + cùng khoá trong 24 giờ → trả lại khách đã tạo.

/** Câu lỗi máy chủ theo mã lỗi ô (form đã kiểm trước — chỉ gặp khi gọi thẳng action). */
const ERROR_TEXT: Readonly<Record<ClientStudioErrorCode, string>> = {
  nameRequired: CLIENT_CREATE_MSG.nameRequired,
  contactNameRequired: "Nhập họ tên đầu mối",
  emailInvalid: EMAIL_INVALID,
  phoneInvalid: PHONE_INVALID,
  websiteInvalid: WEBSITE_INVALID,
  brandNameTooLong: TASK_AREA_MSG.brandNameTooLong,
};

function assertCanCreate(session: AuthSession): void {
  if (!canCreateClient(session.user.workScope, session.user.role === "SYSTEM")) throw new ActionError(CLIENT_STATUS_MSG.createDenied);
}

/** Dữ liệu form: Ngành / Nguồn khách đang dùng, người nhận được khách (thành viên space), PIC mặc định, quyền nhãn / hoá đơn. */
export async function loadClientStudioForm(session: AuthSession, spaceId: string): Promise<ClientStudioFormData> {
  assertCanCreate(session);
  // OGS-383: form chỉ mở cho space Clients (space khác / chưa có Clients → câu lỗi CLIENTS_SPACE_MSG).
  const sid = await assertSpaceAccess(session, await resolveCustomerCreateSpaceId(spaceId), "read");
  const [lookups, leadSources, policy] = await Promise.all([
    loadClientsFormLookups(session, sid),
    db.crmLeadSource.findMany({ where: { spaceId: sid, active: true }, select: { id: true, name: true }, orderBy: [{ order: "asc" }, { name: "asc" }] }),
    loadCustomerPolicy(session, sid),
  ]);
  const me = session.user.id;
  return {
    spaceId: sid,
    industries: lookups.industries,
    leadSources,
    people: lookups.people,
    defaultPicId: lookups.people.some((p) => p.id === me) ? me : "",
    canBrand: true,
    canBilling: policy?.has("customer.billing.view") ?? false,
  };
}

const dupRef = (c: { id: string; name: string; code: string | null }): ClientStudioDuplicate => ({ id: c.id, name: c.name, code: c.code });

/** Khách đã tạo bằng (người, khoá) trong 24 giờ. Khách đã bị xoá → bỏ khoá, coi như chưa tạo. */
async function findIdempotentClient(userId: string, key: string): Promise<ClientStudioResult | null> {
  const row = await db.idempotencyKey.findUnique({ where: { userId_key: { userId, key } }, select: { createdAt: true, customerId: true } });
  if (!row?.customerId || !isFreshIdempotency(row.createdAt, new Date())) return null;
  const customer = await db.crmCustomer.findUnique({ where: { id: row.customerId }, select: { id: true, code: true } });
  if (!customer) {
    await db.idempotencyKey.deleteMany({ where: { userId, key, customerId: row.customerId } });
    return null;
  }
  return { ok: true, id: customer.id, code: customer.code, reused: true };
}

/**
 * Giữ khoá trong transaction tạo khách: bỏ khoá quá 24 giờ / khoá cùng tên chưa gắn khách của người này, rồi chèn khoá. Lần bấm thứ 2 cùng
 * lúc chờ transaction đầu xong rồi lỗi trùng khoá (P2002) → nơi gọi đọc lại khách đã tạo.
 */
async function claimClientKey(tx: Prisma.TransactionClient, userId: string, key: string): Promise<void> {
  const cutoff = new Date(Date.now() - IDEMPOTENCY_TTL_MS);
  await tx.idempotencyKey.deleteMany({ where: { userId, OR: [{ createdAt: { lt: cutoff } }, { key, customerId: null, workItemId: null }] } });
  await tx.idempotencyKey.create({ data: { userId, key } });
}

/** Khách khác trong space có cùng MST (so sau khi bỏ khoảng trắng / gạch, không phân biệt hoa thường) — khách tạo sớm nhất. */
async function findTaxCodeConflict(spaceId: string, taxCode: string): Promise<ClientStudioDuplicate | null> {
  const key = normalizeTaxCode(taxCode);
  if (!key) return null;
  const rows = await db.$queryRaw<{ id: string; name: string; code: string | null }[]>`
    SELECT "id", "name", "code" FROM "crm_customer"
    WHERE "spaceId" = ${spaceId} AND "taxCode" IS NOT NULL AND regexp_replace(lower("taxCode"), '[^0-9a-z]', '', 'g') = ${key}
    ORDER BY "createdAt" ASC LIMIT 1`;
  return rows[0] ? dupRef(rows[0]) : null;
}

const nameConflict = (spaceId: string, name: string) => db.$transaction((tx) => findCustomerNameConflict(tx, spaceId, name));

/** Lưu form Tạo khách hàng. Xem chú thích đầu file. */
export async function createClientStudio(session: AuthSession, spaceId: string, input: unknown): Promise<ClientStudioResult> {
  assertCanCreate(session);
  // OGS-383: chặn space khác Clients TRƯỚC khi kiểm trùng tên / MST (createCustomer cũng kiểm lại).
  const sid = await assertSpaceAccess(session, await resolveCustomerCreateSpaceId(spaceId), "read");
  const raw = (typeof input === "object" && input !== null ? input : {}) as Record<string, unknown>;
  const draft = clientStudioDraftOf(raw);
  const errors = clientStudioErrors(draft, { canBrand: true });
  const bad = firstErrorField(errors);
  if (bad) throw new ActionError(ERROR_TEXT[errors[bad]!]);
  const storeKey = clientIdempotencyStoreKey(raw.idempotencyKey);
  if (storeKey === "invalid") throw new ActionError(TASK_AREA_MSG.idempotencyInvalid);
  const userId = session.user.id;

  if (storeKey) {
    const prior = await findIdempotentClient(userId, storeKey);
    if (prior) return prior;
  }

  const dupName = await nameConflict(sid, draft.name);
  if (dupName) return { ok: false, duplicateName: dupRef(dupName) };

  // MST chỉ ghi khi có quyền thông tin hoá đơn (createCustomer bỏ qua khi không có) → không có quyền thì cũng không kiểm.
  const policy = await loadCustomerPolicy(session, sid);
  const canBilling = policy?.has("customer.billing.view") ?? false;
  const taxCode = canBilling ? draft.taxCode : "";
  if (taxCode && raw.confirmDuplicateTaxCode !== true) {
    const dupTax = await findTaxCodeConflict(sid, taxCode);
    if (dupTax) return { ok: false, duplicateTaxCode: dupTax };
  }

  const brand = draft.brandName ? cleanBrandName(draft.brandName) : null;
  if (brand && "error" in brand) throw new ActionError(brand.error);
  const contact = draft.contactName
    ? parseInput(contactInputSchema, {
        fullName: draft.contactName,
        email: draft.contactEmail || null,
        phone: draft.contactPhone || null,
        isPrimary: true,
        isActive: true,
        type: "COMMERCIAL",
      })
    : null;

  try {
    const created = await createCustomer(
      {
        spaceId: sid,
        name: draft.name,
        ownerId: draft.picId || undefined,
        industryId: draft.industryId || undefined,
        leadSourceId: draft.leadSourceId || undefined,
        status: "PITCHING",
        legalEntity: draft.legalEntity || undefined,
        taxCode: taxCode || undefined,
        billingAddress: draft.address || undefined,
        website: draft.website || undefined,
        tags: normalizeTags(draft.tags) || undefined,
        notes: draft.notes || undefined,
      },
      {
        beforeInsert: storeKey ? (tx) => claimClientKey(tx, userId, storeKey) : undefined,
        afterInsert: async (tx, c) => {
          if (brand && "name" in brand) {
            await tx.customerBrand.create({
              data: { customerId: c.id, name: brand.name, createdById: userId, industryId: c.industryId, channels: [], picId: c.ownerId },
            });
          }
          if (contact) await tx.crmCustomerContact.create({ data: { ...contact, customerId: c.id } });
          if (storeKey) await tx.idempotencyKey.update({ where: { userId_key: { userId, key: storeKey } }, data: { customerId: c.id } });
        },
      },
    );
    return { ok: true, id: created.id, code: created.code ?? null, reused: false };
  } catch (err) {
    if (storeKey && isUniqueViolationError(err)) {
      const prior = await findIdempotentClient(userId, storeKey);
      if (prior) return prior;
    }
    // Người khác vừa tạo cùng tên (kiểm lại trong transaction) → báo như trùng tên thường, kèm link.
    if (err instanceof ActionError) {
      const dup = await nameConflict(sid, draft.name);
      if (dup && err.message === duplicateNameMessage(dup)) return { ok: false, duplicateName: dupRef(dup) };
    }
    throw err;
  }
}
