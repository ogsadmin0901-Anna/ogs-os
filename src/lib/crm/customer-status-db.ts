import type { Prisma } from "@prisma/client";
import { ActionError } from "@/lib/action-error";
import { defaultProfileStatusId } from "@/lib/crm/customer-catalog-model";
import { activeBlockedMessage } from "@/lib/crm/customer-info-model";
import { customerActiveMissing } from "@/lib/crm/customer-active-check";
import {
  CLIENT_STATUS_MSG,
  DEFAULT_CLIENT_STATUS,
  cancelReasonProblem,
  cleanCancelReason,
  isClientStatus,
  legacyStatusIdFor,
  needsActiveRule,
  statusFromLegacyChoice,
  type ClientStatusValue,
} from "@/lib/crm/client-status-model";

// OGS-169 — Hàm ghi trạng thái khách DUY NHẤT. Mọi đường đổi trạng thái (PATCH /api/v1/clients/:id, form hồ sơ / popup Sửa / chọn nhanh ở
// thẻ khách — đều qua createCustomer / updateCustomer trong src/actions/crm.ts, MCP cũng gọi 2 action đó; khách xác nhận báo giá tự chuyển
// Active — tryActivateCustomer ở src/lib/quotes/quote-store.ts, OGS-176) đi qua planCustomerStatus / setCustomerStatus TRONG transaction:
//   - kiểm 5 trạng thái, lý do hủy (client-status-model.ts) và luật Active cũ (pháp nhân / PIC / đầu mối chính — customer-active-check.ts);
//   - ghi status mới + "Trạng thái hồ sơ" cũ theo ánh xạ ngược (màn cũ hiện đúng) + lý do hủy, cùng 1 lệnh → không có 2 trạng thái lệch nhau;
//   - ghi Lịch sử thay đổi (status, profileStatus, cancelReason).
// Sheet / nhập Excel / nhập Sale Funnel KHÔNG đổi trạng thái (khách mới nhận mặc định PITCHING + mục "Pitching" — defaultProfileStatusId chỉ
// chọn mục ánh xạ về PITCHING). Không "server-only" để test DB / script gọi được; không ném lỗi gì ngoài ActionError.

type Tx = Prisma.TransactionClient;

export interface CustomerStatusRequest {
  /** Trạng thái mới (API). undefined = không đổi. Giá trị lạ → lỗi statusInvalid. */
  status?: unknown;
  /** Mục "Trạng thái hồ sơ" cũ người dùng chọn ở màn cũ (nơi gọi đã kiểm thuộc space + đang dùng). */
  legacy?: { id: string; name: string } | null;
  /** Lý do hủy gửi lên (chưa cắt khoảng trắng). undefined / "" = không gửi. */
  cancelReason?: unknown;
}

export interface CustomerStatusCurrent {
  status: ClientStatusValue;
  cancelReason: string | null;
  profileStatus: { id: string; name: string } | null;
}

/** Giá trị SAU khi lưu (đã gộp thay đổi cùng lần lưu) — cho luật Active. */
export interface CustomerActiveFacts {
  legalEntity: string | null | undefined;
  ownerId: string | null | undefined;
  contactUnknownReason: string | null | undefined;
  /** Tạo mới: có đầu mối chính gửi kèm cùng lần lưu không (OGS-128). */
  newPrimaryContact?: boolean;
}

export interface CustomerStatusFields {
  status: ClientStatusValue;
  profileStatusId: string | null;
  cancelReason: string | null;
}

export interface CustomerStatusPlan {
  fields: CustomerStatusFields;
  logs: { field: string; oldValue: string | null; newValue: string | null }[];
  changed: boolean;
}

export interface PlanCustomerStatusInput {
  /** null = tạo khách mới. */
  customerId: string | null;
  spaceId: string;
  /** null = tạo khách mới. */
  current: CustomerStatusCurrent | null;
  request: CustomerStatusRequest;
  active: CustomerActiveFacts;
}

/** Trạng thái đích của yêu cầu; null = yêu cầu không đụng tới trạng thái / lý do hủy. */
function targetStatus(current: CustomerStatusCurrent | null, request: CustomerStatusRequest, reason: string | null): ClientStatusValue | null {
  if (request.status !== undefined && !isClientStatus(request.status)) throw new ActionError(CLIENT_STATUS_MSG.statusInvalid);
  const prefer = request.status !== undefined ? (request.status as ClientStatusValue) : (current?.status ?? null);
  const fromLegacy = request.legacy ? statusFromLegacyChoice(request.legacy.name, prefer) : null;
  if (request.status !== undefined && fromLegacy && fromLegacy !== request.status) throw new ActionError(CLIENT_STATUS_MSG.statusConflict);
  const explicit = (request.status as ClientStatusValue | undefined) ?? fromLegacy;
  if (explicit) return explicit;
  if (current === null) return DEFAULT_CLIENT_STATUS;
  return reason ? current.status : null;
}

/**
 * Kiểm + tính các cột trạng thái của 1 lần lưu (không ghi). null = không đụng tới trạng thái. Lỗi nghiệp vụ → ActionError
 * (trạng thái lạ, thiếu lý do hủy, thiếu điều kiện Active kèm danh sách thiếu).
 */
export async function planCustomerStatus(tx: Tx, input: PlanCustomerStatusInput): Promise<CustomerStatusPlan | null> {
  const { current, request } = input;
  const reason = cleanCancelReason(request.cancelReason);
  const to = targetStatus(current, request, reason);
  if (to === null) return null;
  const from = current?.status ?? null;

  const problem = cancelReasonProblem({ from, to, reason });
  if (problem) throw new ActionError(problem);

  if (needsActiveRule(from, to)) {
    // Luật Active hiện có (customer-active-check.ts) — cùng hàm với khách xác nhận báo giá (OGS-176).
    const missing = await customerActiveMissing(tx, {
      customerId: input.customerId,
      legalEntity: input.active.legalEntity,
      ownerId: input.active.ownerId,
      contactUnknownReason: input.active.contactUnknownReason,
      newPrimaryContact: input.active.newPrimaryContact,
    });
    if (missing.length > 0) throw new ActionError(activeBlockedMessage(missing));
  }

  let profileStatusId: string | null;
  if (request.legacy) profileStatusId = request.legacy.id;
  else if (current && from === to) profileStatusId = current.profileStatus?.id ?? null;
  else {
    const catalog = await tx.crmProfileStatus.findMany({
      where: { spaceId: input.spaceId },
      select: { id: true, name: true, active: true },
      orderBy: [{ order: "asc" }, { name: "asc" }],
    });
    profileStatusId =
      current === null && to === DEFAULT_CLIENT_STATUS ? defaultProfileStatusId(catalog) : legacyStatusIdFor(to, current?.profileStatus ?? null, catalog);
  }

  // Lý do hủy: vào / ở lại Đã hủy → lý do gửi lên (hoặc giữ lý do cũ); rời Đã hủy → giữ lý do cũ để tra cứu.
  const cancelReason = to === "CANCELLED" ? (reason ?? current?.cancelReason ?? null) : (current?.cancelReason ?? null);
  const fields: CustomerStatusFields = { status: to, profileStatusId, cancelReason };
  if (!current) return { fields, logs: [], changed: true };

  const logs: CustomerStatusPlan["logs"] = [];
  if (from !== to) logs.push({ field: CUSTOMER_STATUS_FIELD, oldValue: from, newValue: to });
  if ((current.profileStatus?.id ?? null) !== profileStatusId) {
    const next =
      request.legacy ??
      (profileStatusId ? await tx.crmProfileStatus.findUnique({ where: { id: profileStatusId }, select: { id: true, name: true } }) : null);
    logs.push({ field: CUSTOMER_PROFILE_STATUS_LOG_FIELD, oldValue: current.profileStatus?.name ?? null, newValue: next?.name ?? null });
  }
  if ((current.cancelReason ?? null) !== cancelReason) {
    logs.push({ field: CUSTOMER_CANCEL_REASON_FIELD, oldValue: current.cancelReason?.slice(0, 1000) ?? null, newValue: cancelReason?.slice(0, 1000) ?? null });
  }
  return { fields, logs, changed: logs.length > 0 };
}

/** Tên trường Lịch sử thay đổi của khách. profileStatus trùng CUSTOMER_PROFILE_STATUS_FIELD (customer-catalog-model.ts). */
export const CUSTOMER_STATUS_FIELD = "status";
export const CUSTOMER_CANCEL_REASON_FIELD = "cancelReason";
const CUSTOMER_PROFILE_STATUS_LOG_FIELD = "profileStatus";

/**
 * Đổi trạng thái của 1 khách đã có: kiểm (planCustomerStatus) → ghi status + Trạng thái hồ sơ cũ + lý do hủy cùng 1 lệnh → ghi Lịch sử.
 * Đọc trạng thái hiện tại trong cùng transaction (khoá dòng FOR UPDATE) để 2 lượt đổi cùng lúc không ghi lệch nhau.
 * Trả kế hoạch đã ghi (null = yêu cầu không đụng tới trạng thái).
 */
export async function setCustomerStatus(
  tx: Tx,
  input: { customerId: string; spaceId: string; request: CustomerStatusRequest; active: CustomerActiveFacts; userId: string },
): Promise<CustomerStatusPlan | null> {
  await tx.$queryRaw`SELECT 1 AS ok FROM "crm_customer" WHERE "id" = ${input.customerId} FOR UPDATE`;
  const row = await tx.crmCustomer.findUnique({
    where: { id: input.customerId },
    select: { status: true, cancelReason: true, profileStatus: { select: { id: true, name: true } } },
  });
  if (!row) return null;
  const plan = await planCustomerStatus(tx, {
    customerId: input.customerId,
    spaceId: input.spaceId,
    current: { status: row.status, cancelReason: row.cancelReason, profileStatus: row.profileStatus },
    request: input.request,
    active: input.active,
  });
  if (!plan || !plan.changed) return plan;
  await tx.crmCustomer.update({ where: { id: input.customerId }, data: plan.fields });
  await tx.customerChangeLog.createMany({ data: plan.logs.map((l) => ({ ...l, customerId: input.customerId, userId: input.userId })) });
  return plan;
}
