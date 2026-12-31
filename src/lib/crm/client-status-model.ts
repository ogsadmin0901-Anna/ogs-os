// OGS-169 (V6.3) — Trạng thái khách: 5 giá trị cố định thay 7 "Trạng thái hồ sơ" cũ. THUẦN (server, client, test) — test:
// client-status-model.test.ts. Phần đọc / ghi DB: customer-status-db.ts (setCustomerStatus — mọi đường ghi trạng thái đi qua đó).
//
// - Cho chuyển giữa mọi cặp trạng thái (spec mục 5). OGS-394: ai được chọn tay ô nào + tự đổi theo quy trình Create Studio — mục "Luật đổi
//   trạng thái" cuối file; chọn tay KHÔNG còn kiểm luật Active cũ (pháp nhân / PIC / đầu mối) — chỉ tự đổi khi khách xác nhận báo giá /
//   nộp email đồng ý còn kiểm (tryActivateCustomer — quote-store.ts).
// - Vào CANCELLED bắt buộc lý do (cắt khoảng trắng, ≤ 500 ký tự). Rời CANCELLED giữ lý do cũ để tra cứu.
// - Danh mục "Trạng thái hồ sơ" cũ chỉ còn để màn cũ hiển thị: tên cũ → trạng thái mới (Anna chốt 19/12), trạng thái mới → tên cũ
//   (ánh xạ ngược, để màn cũ hiện đúng tới khi có US chuyển hẳn bộ lọc / màu / kanban sang 5 trạng thái).
// - Tạo khách / Nhãn qua API: chỉ CEO (role ceo hoặc Admin hệ thống) và Manager (vai v63_mgr của OGS-166); Finance kiêm vai khác vẫn
//   chỉ đọc (OGS-174); bot chỉ xem.

import { profileStatusLabelKey } from "@/lib/crm/customer-catalog-model";
import type { WorkViewScope } from "@/lib/tasks/work-view-model";

// OGS-356: thêm NEGOTIATING (Đang đàm phán HĐ) giữa Đang chào dịch vụ và Đang hoạt động. OGS-394: khách "Dealing contract" cũ đang PITCHING
// được chuyển sang NEGOTIATING 1 lần (file SQL). Thứ tự mảng = thứ tự hiển thị / sắp xếp.
export const CLIENT_STATUSES = ["PITCHING", "NEGOTIATING", "ACTIVE", "PAUSED", "INACTIVE", "CANCELLED"] as const;
export type ClientStatusValue = (typeof CLIENT_STATUSES)[number];

export const DEFAULT_CLIENT_STATUS: ClientStatusValue = "PITCHING";

export const isClientStatus = (v: unknown): v is ClientStatusValue =>
  typeof v === "string" && (CLIENT_STATUSES as readonly string[]).includes(v);

/** Nhãn tiếng Việt (câu gốc) — giao diện đọc bản dịch ở messages common.clientStatus.<mã>. */
export const CLIENT_STATUS_LABELS: Readonly<Record<ClientStatusValue, string>> = {
  PITCHING: "Đang chào dịch vụ",
  NEGOTIATING: "Đang đàm phán HĐ",
  ACTIVE: "Đang hoạt động",
  PAUSED: "Tạm hoãn",
  INACTIVE: "Ngưng hoạt động",
  CANCELLED: "Đã hủy",
};

// ---------- Ánh xạ với danh mục "Trạng thái hồ sơ" cũ ----------

/**
 * Khoá trạng thái cũ chuẩn (profileStatusLabelKey) → trạng thái mới (Anna chốt 19/12). OGS-394: "Dealing contract" → NEGOTIATING (Đang đàm phán
 * HĐ) — dải trạng thái hiện đúng hồ sơ khách; khách cũ bị gộp vào PITCHING ở OGS-169 được sửa 1 lần bằng
 * prisma/sql/2026-12-30-ogs394-dealing-contract-negotiating.sql.
 */
const LEGACY_KEY_TO_STATUS: Readonly<Record<string, ClientStatusValue>> = {
  pitching: "PITCHING",
  dealingContract: "NEGOTIATING",
  signOff: "ACTIVE",
  active: "ACTIVE",
  pending: "PAUSED",
  inactiveClosed: "INACTIVE",
  cancel: "CANCELLED",
};

/** Trạng thái mới → khoá trạng thái cũ hiển thị ở màn cũ (chiều ngược). */
export const STATUS_TO_LEGACY_KEY: Readonly<Record<ClientStatusValue, string>> = {
  PITCHING: "pitching",
  NEGOTIATING: "dealingContract",
  ACTIVE: "active",
  PAUSED: "pending",
  INACTIVE: "inactiveClosed",
  CANCELLED: "cancel",
};

/** Tên trạng thái cũ (đúng tên nạp sẵn) của trạng thái mới — để tìm trong danh mục của space. */
export const STATUS_TO_LEGACY_NAME: Readonly<Record<ClientStatusValue, string>> = {
  PITCHING: "Pitching",
  NEGOTIATING: "Dealing contract",
  ACTIVE: "Active",
  PAUSED: "Pending",
  INACTIVE: "Inactive/ Closed",
  CANCELLED: "Cancel",
};

/** Tên trạng thái cũ có thuộc 7 trạng thái chuẩn không (tên lạ do Admin tự thêm → false). */
export function isKnownLegacyStatus(name: string | null | undefined): boolean {
  const key = name ? profileStatusLabelKey(name) : null;
  return !!key && key in LEGACY_KEY_TO_STATUS;
}

/** Tên trạng thái hồ sơ cũ → trạng thái mới. Không có / tên lạ → PITCHING (spec mục 5). */
export function statusFromLegacyName(name: string | null | undefined): ClientStatusValue {
  const key = name ? profileStatusLabelKey(name) : null;
  return (key && LEGACY_KEY_TO_STATUS[key]) || DEFAULT_CLIENT_STATUS;
}

/**
 * Trạng thái mới khi người dùng chọn mục cũ `name` (form màn cũ / API gửi profileStatusId). Mục đó chính là ánh xạ ngược của `prefer`
 * (trạng thái gửi kèm, không có thì trạng thái hiện tại) → giữ `prefer`. Còn lại như statusFromLegacyName (OGS-394: "Dealing contract" →
 * NEGOTIATING).
 */
export function statusFromLegacyChoice(name: string | null | undefined, prefer: ClientStatusValue | null | undefined): ClientStatusValue {
  const key = name ? profileStatusLabelKey(name) : null;
  if (prefer && key && STATUS_TO_LEGACY_KEY[prefer] === key) return prefer;
  return statusFromLegacyName(name);
}

/**
 * Mục danh mục cũ để ghi cùng trạng thái mới (ánh xạ ngược): mục hiện tại đã khớp trạng thái mới → giữ (vd "Sign off" vẫn là ACTIVE);
 * không thì mục chuẩn của trạng thái mới (ưu tiên mục đang dùng); danh mục không có → null (màn cũ hiện "—").
 */
export function legacyStatusIdFor<T extends { id: string; name: string; active: boolean }>(
  status: ClientStatusValue,
  current: { id: string; name: string } | null,
  catalog: readonly T[],
): string | null {
  if (current && isKnownLegacyStatus(current.name) && statusFromLegacyName(current.name) === status) return current.id;
  const key = STATUS_TO_LEGACY_KEY[status];
  const matches = catalog.filter((x) => profileStatusLabelKey(x.name) === key);
  return (matches.find((x) => x.active) ?? matches[0])?.id ?? null;
}

// ---------- Lý do hủy ----------

export const CANCEL_REASON_MAX = 500;

/** Lý do hủy ghi cho khách Cancel cũ chưa có lý do (Anna chốt 19/12) — cùng chữ với file SQL OGS-169. */
export const LEGACY_CANCEL_REASON = "Chưa ghi lý do (dữ liệu cũ)";

/** Câu lỗi (đã đăng ký ở src/i18n/server-error-sources.ts). */
export const CLIENT_STATUS_MSG = {
  statusInvalid: "Trạng thái khách không hợp lệ — chỉ nhận PITCHING, NEGOTIATING, ACTIVE, PAUSED, INACTIVE, CANCELLED",
  cancelReasonRequired: "Nhập lý do hủy khi chuyển khách sang Đã hủy",
  cancelReasonTooLong: "Lý do hủy tối đa 500 ký tự",
  cancelReasonNotCancelled: "Chỉ ghi lý do hủy khi khách ở trạng thái Đã hủy",
  statusConflict: "Trạng thái gửi lên không khớp trạng thái hồ sơ đã chọn",
  createDenied: "Bạn không có quyền tạo khách hoặc nhãn — chỉ CEO và Commercial Manager được tạo",
  readOnly: "Bạn chỉ có quyền xem khách hàng",
} as const;

/** Lý do hủy đã cắt khoảng trắng; rỗng → null. Không phải chuỗi (null / undefined) → null. */
export function cleanCancelReason(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const v = raw.trim();
  return v ? v : null;
}

/**
 * Kiểm lý do hủy của 1 lần đổi trạng thái. `reason` = lý do gửi lên (đã cắt); `current` = lý do đang lưu.
 * - Vào CANCELLED (từ trạng thái khác): bắt buộc lý do gửi lên.
 * - Đang CANCELLED và ở lại: gửi lý do mới thì thay, không gửi thì giữ.
 * - Trạng thái sau không phải CANCELLED: không nhận lý do mới (rời Đã hủy vẫn giữ lý do cũ).
 * Trả câu lỗi hoặc null.
 */
export function cancelReasonProblem(input: {
  from: ClientStatusValue | null;
  to: ClientStatusValue;
  reason: string | null;
}): string | null {
  if (input.reason && input.reason.length > CANCEL_REASON_MAX) return CLIENT_STATUS_MSG.cancelReasonTooLong;
  if (input.to !== "CANCELLED") return input.reason ? CLIENT_STATUS_MSG.cancelReasonNotCancelled : null;
  if (input.from !== "CANCELLED" && !input.reason) return CLIENT_STATUS_MSG.cancelReasonRequired;
  return null;
}

/** Ném lỗi (qua `fail`) nếu lý do hủy không hợp lệ — tiện cho nơi gọi có kiểu lỗi riêng (ActionError…). */
export function assertCancelReason(input: Parameters<typeof cancelReasonProblem>[0], fail: (message: string) => Error): void {
  const problem = cancelReasonProblem(input);
  if (problem) throw fail(problem);
}

/** Có phải kiểm luật Active không: chỉ khi ĐỔI sang ACTIVE (kể cả tạo mới chọn luôn ACTIVE — `from` = null). */
export const needsActiveRule = (from: ClientStatusValue | null, to: ClientStatusValue): boolean => to === "ACTIVE" && from !== "ACTIVE";

// ---------- Quyền tạo ----------

/**
 * Ai tạo / sửa được khách / nhãn (spec mục 8): CEO (role ceo / v63_ceo hoặc Admin hệ thống → phạm vi "all") và Manager (vai v63_mgr — OGS-166,
 * cùng bảng quyền client.create / brand.create). OGS-329 (gộp quyền nhiều vai): tài khoản kiêm Quản lý kinh doanh + Tài chính được làm;
 * chỉ Finance (OGS-174 — chỉ đọc), Staff, People → không. Bot (enum SYSTEM) chỉ xem.
 */
export function canCreateClient(scope: WorkViewScope, isBot: boolean): boolean {
  if (isBot) return false;
  if (scope.kind === "all") return true;
  return scope.groups.includes("manager");
}

// ---------- Form màn cũ (chọn "Trạng thái hồ sơ") ----------

/**
 * Ô "Lý do hủy" của form màn cũ khi chọn mục trạng thái hồ sơ `chosenName` (spec mục 7): chỉ hiện khi mục đó ánh xạ sang Đã hủy; bắt buộc
 * khi khách CHƯA ở Đã hủy. `value` = lý do gửi lên (undefined = không gửi).
 */
export function legacyFormCancelReason(input: {
  currentStatus: ClientStatusValue | null | undefined;
  chosenName: string | null | undefined;
  reason: string;
}): { show: boolean; missing: boolean; value: string | undefined } {
  const show = !!input.chosenName && statusFromLegacyName(input.chosenName) === "CANCELLED";
  const reason = input.reason.trim();
  return {
    show,
    missing: show && input.currentStatus !== "CANCELLED" && !reason,
    value: show && reason ? reason.slice(0, CANCEL_REASON_MAX) : undefined,
  };
}

// ---------- OGS-394: Luật đổi trạng thái (dải 5 ô Client 360, form Sửa, Kanban, API, MCP — máy chủ kiểm ở setCustomerStatus) ----------

/**
 * Mốc phát hành OGS-394 (hằng số, không lấy giờ máy lúc chạy): khách tạo TRƯỚC mốc này và chưa có báo giá đã gửi / email đồng ý trong OS =
 * "khách cũ" — ai xem được khách cũng chọn tay được cả 5 ô. 01:00 30/12/2026 giờ VN.
 */
export const CLIENT_STATUS_RULE_SINCE = new Date("2026-12-30T01:00:00+07:00");

/** 5 ô của dải trạng thái, theo thứ tự hiển thị. Ô "Đã kết thúc" lưu thành INACTIVE (Ngưng hoạt động); khách Đã hủy cũng sáng ô này. */
export const STATUS_STRIP_CELLS = ["PITCHING", "NEGOTIATING", "ACTIVE", "PAUSED", "INACTIVE"] as const;
export type StatusStripCell = (typeof STATUS_STRIP_CELLS)[number];
export const isStatusStripCell = (v: unknown): v is StatusStripCell => typeof v === "string" && (STATUS_STRIP_CELLS as readonly string[]).includes(v);

/** 3 ô đầu — khách mới đi theo quy trình (gửi báo giá / nộp email đồng ý); chọn tay chỉ CEO (hoặc khách cũ). */
const PROCESS_STATUSES: readonly ClientStatusValue[] = ["PITCHING", "NEGOTIATING", "ACTIVE"];
export const isProcessStatus = (s: ClientStatusValue): boolean => PROCESS_STATUSES.includes(s);

/** Các bước tự đổi trạng thái. */
export const STATUS_AUTO_STEPS = ["quote_sent", "approval_email", "quote_confirmed"] as const;
export type StatusAutoStep = (typeof STATUS_AUTO_STEPS)[number];

/** Ai / cái gì đổi trạng thái: người chọn tay (CEO hay không) hoặc hệ thống tự đổi theo bước quy trình. */
export type StatusChangeBy = { by: "manual"; isCeo: boolean } | { by: "auto"; step: StatusAutoStep };

/** Trường Lịch sử thay đổi của khách ghi "cách đổi" trạng thái (cùng lần ghi với dòng "status"). */
export const CUSTOMER_STATUS_SOURCE_FIELD = "statusSource";

/** Mã "cách đổi" ghi ở Lịch sử thay đổi của khách (trường CUSTOMER_STATUS_SOURCE_FIELD). */
export type StatusChangeSource = "manual" | StatusAutoStep;
export const STATUS_CHANGE_SOURCES: readonly StatusChangeSource[] = ["manual", ...STATUS_AUTO_STEPS];
export const isStatusChangeSource = (v: unknown): v is StatusChangeSource =>
  typeof v === "string" && (STATUS_CHANGE_SOURCES as readonly string[]).includes(v);
export const statusChangeSource = (change: StatusChangeBy): StatusChangeSource => (change.by === "manual" ? "manual" : change.step);

/** Câu báo (đã đăng ký ở src/i18n/server-error-sources.ts). Phần sau dấu "—" là gợi ý bước cần làm (dải trạng thái hiện nguyên câu). */
export const STATUS_RULE_MSG = {
  needQuoteSent: "Khách mới tự chuyển trạng thái theo quy trình — bước cần làm: Gửi báo giá đã được CEO duyệt cho khách (chỉ CEO chọn tay được ô này)",
  needApprovalEmail:
    "Khách mới tự chuyển trạng thái theo quy trình — bước cần làm: Nộp link email khách đồng ý báo giá ở bước Duyệt của dự án (Tạo dự án) (chỉ CEO chọn tay được ô này)",
  stripCellInvalid: "Trạng thái khách không hợp lệ — dải trạng thái chỉ nhận Đang chào dịch vụ, Đang đàm phán HĐ, Đang hoạt động, Tạm hoãn, Đã kết thúc",
} as const;

/** CEO theo luật đổi trạng thái: phạm vi xem "all" (vai CEO V6.3 / Admin hệ thống), không phải bot. Manager coi như người thường. */
export const isStatusCeo = (scope: WorkViewScope, isBot: boolean): boolean => !isBot && scope.kind === "all";

/** Khách cũ: tạo trước mốc phát hành VÀ chưa có báo giá đã gửi hay email khách đồng ý trong OS. */
export function isLegacyClient(facts: { createdAt: Date; hasSentQuote: boolean; hasApprovalEmail: boolean }, since: Date = CLIENT_STATUS_RULE_SINCE): boolean {
  return facts.createdAt.getTime() < since.getTime() && !facts.hasSentQuote && !facts.hasApprovalEmail;
}

/**
 * Chọn tay `from` → `to` có được không (spec mục 8). Trả câu báo (gợi ý bước cần làm) hoặc null = được.
 *  - Không đổi gì / CEO → được. Tạm hoãn, Đã kết thúc (Ngưng hoạt động) → ai xem được khách cũng được. Đã hủy giữ luật hủy cũ ở nơi gọi.
 *  - 3 ô đầu: khách cũ → được; khách mới → chỉ CEO (người khác nhận gợi ý). Tạo khách mới ở trạng thái mặc định (PITCHING) → được.
 * Không kiểm luật Active cũ (pháp nhân / PIC / đầu mối chính).
 */
export function manualStatusProblem(input: {
  from: ClientStatusValue | null;
  to: ClientStatusValue;
  isCeo: boolean;
  /** Chỉ cần khi người gọi không phải CEO và `to` là 1 trong 3 ô đầu (gọi lười để khỏi đọc DB). */
  legacy: boolean | (() => boolean);
}): string | null {
  const { from, to } = input;
  if (from === to || input.isCeo || !isProcessStatus(to)) return null;
  if (from === null && to === DEFAULT_CLIENT_STATUS) return null;
  const legacy = typeof input.legacy === "function" ? input.legacy() : input.legacy;
  if (legacy) return null;
  return to === "ACTIVE" ? STATUS_RULE_MSG.needApprovalEmail : STATUS_RULE_MSG.needQuoteSent;
}

/** Trạng thái đích của từng bước tự đổi. */
const AUTO_TARGET: Readonly<Record<StatusAutoStep, ClientStatusValue>> = {
  quote_sent: "NEGOTIATING",
  approval_email: "ACTIVE",
  quote_confirmed: "ACTIVE",
};

/**
 * Tự đổi theo bước quy trình: trạng thái đích, hoặc null = giữ nguyên. Chỉ tiến lên (không tự lùi: khách Đang hoạt động gửi báo giá không về
 * Đang đàm phán HĐ); khách Tạm hoãn / Ngưng hoạt động / Đã hủy không tự đổi.
 */
export function autoStatusTarget(from: ClientStatusValue, step: StatusAutoStep): ClientStatusValue | null {
  if (from !== "PITCHING" && from !== "NEGOTIATING") return null;
  const to = AUTO_TARGET[step];
  return CLIENT_STATUSES.indexOf(to) > CLIENT_STATUSES.indexOf(from) ? to : null;
}

/** Ô của dải trạng thái đang sáng (Ngưng hoạt động / Đã hủy → ô Đã kết thúc = INACTIVE). */
export const stripCellOf = (status: ClientStatusValue): StatusStripCell => (status === "CANCELLED" ? "INACTIVE" : status);
