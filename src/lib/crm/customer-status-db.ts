import type { Prisma } from "@prisma/client";
import { ActionError } from "@/lib/action-error";
import { defaultProfileStatusId } from "@/lib/crm/customer-catalog-model";
import {
  CLIENT_STATUS_MSG,
  CUSTOMER_STATUS_SOURCE_FIELD,
  DEFAULT_CLIENT_STATUS,
  autoStatusTarget,
  cancelReasonProblem,
  cleanCancelReason,
  isClientStatus,
  isLegacyClient,
  isProcessStatus,
  legacyStatusIdFor,
  manualStatusProblem,
  statusChangeSource,
  statusFromLegacyChoice,
  type ClientStatusValue,
  type StatusAutoStep,
  type StatusChangeBy,
} from "@/lib/crm/client-status-model";

// OGS-169 — Hàm ghi trạng thái khách DUY NHẤT. Mọi đường đổi trạng thái (PATCH /api/v1/clients/:id, form hồ sơ / popup Sửa / chọn nhanh ở
// thẻ khách — đều qua createCustomer / updateCustomer trong src/actions/crm.ts, MCP cũng gọi 2 action đó; khách xác nhận báo giá tự chuyển
// Active — tryActivateCustomer ở src/lib/quotes/quote-store.ts, OGS-176) đi qua planCustomerStatus / setCustomerStatus TRONG transaction:
//   - kiểm 5 trạng thái, lý do hủy (client-status-model.ts) và OGS-394 luật đổi trạng thái (manualStatusProblem: ai chọn tay được ô nào —
//     khách cũ / khách mới, CEO; autoStatusTarget: tự đổi chỉ tiến lên, khách Tạm hoãn / Ngưng hoạt động / Đã hủy không tự đổi). Chọn tay
//     KHÔNG còn kiểm luật Active cũ (pháp nhân / PIC / đầu mối) — Anna chốt; tự đổi khi khách xác nhận báo giá / nộp email đồng ý vẫn kiểm
//     ở tryActivateCustomer (quote-store.ts);
//   - ghi status mới + "Trạng thái hồ sơ" cũ theo ánh xạ ngược (màn cũ hiện đúng) + lý do hủy, cùng 1 lệnh → không có 2 trạng thái lệch nhau;
//   - ghi Lịch sử thay đổi (status, profileStatus, cancelReason) + "cách đổi" (statusSource: đổi tay / tự đổi theo bước nào).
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
  /** OGS-394: người chọn tay (CEO hay không) hay hệ thống tự đổi theo bước nào. */
  change: StatusChangeBy;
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
 * Khách cũ (OGS-394): tạo trước mốc phát hành VÀ chưa có báo giá đã gửi (sentAt) hay xác nhận báo giá / email khách đồng ý trong OS.
 * Không có khách → false.
 */
export async function loadIsLegacyClient(tx: Tx, customerId: string): Promise<boolean> {
  const [row, sent, confirmed] = await Promise.all([
    tx.crmCustomer.findUnique({ where: { id: customerId }, select: { createdAt: true } }),
    tx.quote.count({ where: { clientId: customerId, sentAt: { not: null } } }),
    tx.quoteConfirmation.count({ where: { quote: { clientId: customerId } } }),
  ]);
  if (!row) return false;
  return isLegacyClient({ createdAt: row.createdAt, hasSentQuote: sent > 0, hasApprovalEmail: confirmed > 0 });
}

/**
 * Kiểm + tính các cột trạng thái của 1 lần lưu (không ghi). null = không đụng tới trạng thái (hoặc tự đổi không áp dụng — không tự lùi,
 * khách Tạm hoãn / Ngưng hoạt động / Đã hủy). Lỗi nghiệp vụ → ActionError (trạng thái lạ, thiếu lý do hủy, chọn tay ô không được phép —
 * câu báo có gợi ý bước cần làm).
 */
export async function planCustomerStatus(tx: Tx, input: PlanCustomerStatusInput): Promise<CustomerStatusPlan | null> {
  const { current, request, change } = input;
  const reason = cleanCancelReason(request.cancelReason);
  const to = targetStatus(current, request, reason);
  if (to === null) return null;
  const from = current?.status ?? null;

  if (change.by === "auto") {
    if (from === null || autoStatusTarget(from, change.step) !== to) return null;
  } else if (from !== to) {
    // Đọc "khách cũ" chỉ khi cần (không phải CEO, ô thuộc 3 ô đầu) — khách mới tạo (customerId null) luôn là khách mới.
    let legacy: boolean | null = null;
    if (input.customerId && !change.isCeo && isProcessStatus(to)) legacy = await loadIsLegacyClient(tx, input.customerId);
    const problem = manualStatusProblem({ from, to, isCeo: change.isCeo, legacy: legacy ?? false });
    if (problem) throw new ActionError(problem);
  }

  const problem = cancelReasonProblem({ from, to, reason });
  if (problem) throw new ActionError(problem);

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
  if (from !== to) {
    logs.push({ field: CUSTOMER_STATUS_FIELD, oldValue: from, newValue: to });
    logs.push({ field: CUSTOMER_STATUS_SOURCE_FIELD, oldValue: null, newValue: statusChangeSource(change) });
  }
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
export { CUSTOMER_STATUS_SOURCE_FIELD };
export const CUSTOMER_CANCEL_REASON_FIELD = "cancelReason";
const CUSTOMER_PROFILE_STATUS_LOG_FIELD = "profileStatus";

/**
 * Đổi trạng thái của 1 khách đã có: kiểm (planCustomerStatus) → ghi status + Trạng thái hồ sơ cũ + lý do hủy cùng 1 lệnh → ghi Lịch sử.
 * Đọc trạng thái hiện tại trong cùng transaction (khoá dòng FOR UPDATE) để 2 lượt đổi cùng lúc không ghi lệch nhau.
 * Trả kế hoạch đã ghi (null = yêu cầu không đụng tới trạng thái).
 */
export async function setCustomerStatus(
  tx: Tx,
  input: { customerId: string; spaceId: string; request: CustomerStatusRequest; change: StatusChangeBy; userId: string },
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
    change: input.change,
  });
  if (!plan || !plan.changed) return plan;
  await tx.crmCustomer.update({ where: { id: input.customerId }, data: plan.fields });
  await tx.customerChangeLog.createMany({ data: plan.logs.map((l) => ({ ...l, customerId: input.customerId, userId: input.userId })) });
  return plan;
}

/**
 * OGS-394 — tự đổi trạng thái theo bước quy trình Create Studio (gửi báo giá CEO đã duyệt → Đang đàm phán HĐ; nộp email đồng ý / khách xác
 * nhận báo giá → Đang hoạt động). Không ném lỗi nghiệp vụ: không áp dụng (không tự lùi, khách Tạm hoãn / Ngưng hoạt động / Đã hủy) → null.
 * `userId` = người làm bước kích hoạt (Lịch sử ghi kèm "cách đổi" = bước tự đổi).
 */
export async function autoAdvanceCustomerStatus(
  tx: Tx,
  input: { customerId: string; step: StatusAutoStep; userId: string },
): Promise<CustomerStatusPlan | null> {
  const row = await tx.crmCustomer.findUnique({ where: { id: input.customerId }, select: { spaceId: true, status: true } });
  if (!row) return null;
  const to = autoStatusTarget(row.status, input.step);
  if (!to) return null;
  return setCustomerStatus(tx, { customerId: input.customerId, spaceId: row.spaceId, request: { status: to }, change: { by: "auto", step: input.step }, userId: input.userId });
}
