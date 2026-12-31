// OGS-176 — Báo giá có phiên bản theo Nhãn + xác nhận của khách. Luật THUẦN (không import db) dùng chung: API /api/v1 (brands/[id]/quotes,
// quotes/[id]/*), server action của khối "Báo giá" ở hồ sơ khách, kho ghi (quote-store.ts) và test (quote-model.test.ts).
//
// Luồng: Nháp → (submit) Chờ quản lý rà → (mgr-approve) Chờ CEO duyệt → (ceo-approve) CEO đã duyệt [từ đây khoá file] → (send) Đã gửi
// khách → (confirm, đúng phiên bản) Khách xác nhận → sinh 1 việc "Soạn phụ lục" + thử chuyển khách sang Active.
// Sửa = tạo phiên bản mới (new-version, trên bản mới nhất, trừ bản Khách xác nhận): bản cũ → Đã thay thế, bản mới = version + 1, Nháp.
//
// Quyền (spec mục 8) theo nhóm vai trò của OGS-174 (work-view-model.ts): soạn / nộp / phiên bản mới: CEO, Quản lý, Nhân viên (khách thuộc
// nhóm mình) · xem: thêm Finance (chỉ đọc) · duyệt để trình: Quản lý của nhóm khách, CEO · duyệt cuối: CEO · gửi khách: CEO, Quản lý,
// Nhân viên của nhóm khách (OGS-211 spec mục 8) · lưu xác nhận: CEO, Quản lý của nhóm khách. Không đủ quyền → 403.

import { ActionError } from "@/lib/action-error";
import { isCustomerReadOnly, type WorkViewScope } from "@/lib/tasks/work-view-model";

// ---------- Trạng thái ----------

export const QUOTE_STATUSES = ["DRAFT", "PENDING_MANAGER", "PENDING_CEO", "CEO_APPROVED", "SENT", "CONFIRMED", "SUPERSEDED"] as const;
export type QuoteStatusValue = (typeof QUOTE_STATUSES)[number];

/** Tên trạng thái theo spec (API trả kèm `status_label`; giao diện dùng bản dịch messages `…customerQuotesBlock.status.<mã>`). */
export const QUOTE_STATUS_LABEL: Record<QuoteStatusValue, string> = {
  DRAFT: "Nháp",
  PENDING_MANAGER: "Chờ quản lý rà",
  PENDING_CEO: "Chờ CEO duyệt",
  CEO_APPROVED: "CEO đã duyệt",
  SENT: "Đã gửi khách",
  CONFIRMED: "Khách xác nhận",
  SUPERSEDED: "Đã thay thế",
};

/**
 * Trạng thái còn đổi được file: CHỈ Nháp. Đã nộp thì file đứng yên để Quản lý rà và CEO duyệt đúng một file — muốn sửa thì tạo Phiên bản
 * mới (spec mục 4). Cùng điều kiện với trigger quotes_read_only (prisma/sql/2026-12-19-ogs176-r2-file-lock.sql).
 */
export const QUOTE_EDITABLE_STATUSES: readonly QuoteStatusValue[] = ["DRAFT"];

export const canEditQuoteFile = (status: QuoteStatusValue): boolean => QUOTE_EDITABLE_STATUSES.includes(status);

/** Cờ `read_only` (spec mục 6): từ CEO đã duyệt trở đi (kể cả Đã thay thế). Bản đã nộp chưa duyệt cũng không đổi file được (canEditQuoteFile). */
export const isQuoteReadOnly = (status: QuoteStatusValue): boolean =>
  status === "CEO_APPROVED" || status === "SENT" || status === "CONFIRMED" || status === "SUPERSEDED";

/** Câu báo khi đổi file sai trạng thái: đã duyệt → chỉ đọc; đã nộp → dùng Phiên bản mới. */
export const quoteFileLockedMessage = (status: QuoteStatusValue): string => (isQuoteReadOnly(status) ? QUOTE_MSG.readOnly : QUOTE_MSG.fileLocked);

// ---------- Hành động ----------

export const QUOTE_STEP_ACTIONS = ["submit", "mgr-approve", "ceo-approve", "send"] as const;
export type QuoteStepAction = (typeof QUOTE_STEP_ACTIONS)[number];
export type QuoteAction = "view" | "create" | "edit" | "new-version" | QuoteStepAction | "confirm";

export const isQuoteStepAction = (v: unknown): v is QuoteStepAction => typeof v === "string" && (QUOTE_STEP_ACTIONS as readonly string[]).includes(v);

/** Bước chuyển: từ trạng thái nào sang trạng thái nào (spec mục 5). */
export const QUOTE_STEPS: Record<QuoteStepAction, { from: QuoteStatusValue; to: QuoteStatusValue }> = {
  submit: { from: "DRAFT", to: "PENDING_MANAGER" },
  "mgr-approve": { from: "PENDING_MANAGER", to: "PENDING_CEO" },
  "ceo-approve": { from: "PENDING_CEO", to: "CEO_APPROVED" },
  send: { from: "CEO_APPROVED", to: "SENT" },
};

/** Tạo phiên bản mới được từ bản này không (bản mới nhất kiểm riêng): mọi trạng thái trừ Khách xác nhận / Đã thay thế. */
export const canSupersede = (status: QuoteStatusValue): boolean => status !== "CONFIRMED" && status !== "SUPERSEDED";

// ---------- Người gọi ----------

/** Nhóm vai trò của người gọi (OGS-174) + nhóm khách của họ. */
export interface QuoteActor {
  userId: string;
  ceo: boolean;
  finance: boolean;
  manager: boolean;
  staff: boolean;
  /** Team dùng cho khách (Quản lý: team mình quản lý + team mình; Nhân viên: team mình) — so với crm_customer.team_id. */
  clientTeamIds: readonly string[];
}

/**
 * Từ phạm vi xem đã gắn vào session (session.user.workScope): "all" = CEO / Quản trị. Tài khoản bot (enum SYSTEM — phạm vi "all") chỉ XEM:
 * luồng ra tiền, duyệt / gửi / xác nhận phải là người. Finance chỉ xem — cùng luật isCustomerReadOnly của OGS-174 (Finance chỉ đọc hồ sơ
 * khách). OGS-329 (gộp quyền nhiều vai): Finance kiêm Quản lý / Nhân viên = hợp quyền — xem mọi báo giá (Finance) + làm như Quản lý /
 * Nhân viên với khách team mình.
 */
export function quoteActorOf(userId: string, scope: WorkViewScope, isBot = false): QuoteActor {
  if (isBot) return { userId, ceo: false, finance: true, manager: false, staff: false, clientTeamIds: [] };
  if (scope.kind === "all") return { userId, ceo: true, finance: false, manager: false, staff: false, clientTeamIds: [] };
  if (isCustomerReadOnly(scope)) return { userId, ceo: false, finance: true, manager: false, staff: false, clientTeamIds: scope.clientTeamIds };
  return {
    userId,
    ceo: false,
    finance: scope.groups.includes("finance"),
    manager: scope.groups.includes("manager"),
    staff: scope.groups.includes("staff"),
    clientTeamIds: scope.clientTeamIds,
  };
}

/** Khách của báo giá: người phụ trách + nhóm phụ trách của khách (crm_customer.team_id — bảng teams, OGS-174). */
export interface QuoteCustomerFacts {
  ownerId: string | null;
  teamId: string | null;
}

/** Khách thuộc nhóm của người gọi (hoặc người gọi phụ trách khách) — cùng luật canOpenCustomer (work-view-model.ts). */
export function isCustomerInTeam(actor: QuoteActor, customer: QuoteCustomerFacts): boolean {
  if (customer.ownerId && customer.ownerId === actor.userId) return true;
  return customer.teamId !== null && actor.clientTeamIds.includes(customer.teamId);
}

/** Người gọi được làm `action` trên báo giá của khách này không (spec mục 8). */
export function quoteCan(actor: QuoteActor, customer: QuoteCustomerFacts, action: QuoteAction): boolean {
  if (actor.ceo) return true;
  const inTeam = isCustomerInTeam(actor, customer);
  const teamManager = actor.manager && inTeam;
  const teamWriter = (actor.manager || actor.staff) && inTeam;
  switch (action) {
    case "view":
      return actor.finance || teamWriter;
    case "create":
    case "edit":
    case "new-version":
    case "submit":
    // OGS-211 (spec mục 8): gửi khách đúng bản đã duyệt — Manager, Staff, CEO.
    case "send":
      return teamWriter;
    case "mgr-approve":
    case "confirm":
      return teamManager;
    case "ceo-approve":
      return false;
  }
}

/** Các nút người gọi thấy (giao diện ẩn nút không có quyền; máy chủ vẫn kiểm lại). */
export function quoteAbilities(actor: QuoteActor, customer: QuoteCustomerFacts): Record<Exclude<QuoteAction, "view">, boolean> {
  return {
    create: quoteCan(actor, customer, "create"),
    edit: quoteCan(actor, customer, "edit"),
    "new-version": quoteCan(actor, customer, "new-version"),
    submit: quoteCan(actor, customer, "submit"),
    "mgr-approve": quoteCan(actor, customer, "mgr-approve"),
    "ceo-approve": quoteCan(actor, customer, "ceo-approve"),
    send: quoteCan(actor, customer, "send"),
    confirm: quoteCan(actor, customer, "confirm"),
  };
}

// ---------- Câu báo + mã HTTP ----------

/** Lỗi nghiệp vụ báo giá có mã HTTP riêng (API /api/v1 đọc `httpStatus`; server action hiện câu như ActionError thường). */
export class QuoteError extends ActionError {
  constructor(
    message: string,
    readonly httpStatus: number,
  ) {
    super(message);
  }
}

export const QUOTE_MSG = {
  notFound: "Không tìm thấy báo giá",
  brandNotFound: "Không tìm thấy nhãn của khách",
  forbidden: "Bạn không có quyền làm thao tác này với báo giá của khách này",
  wrongStatus: "Báo giá đang ở trạng thái “{status}” — không làm được thao tác này, tải lại trang",
  readOnly: "Báo giá đã được CEO duyệt — chỉ xem, không sửa được file",
  fileLocked: "Báo giá đã nộp — không đổi file được nữa, muốn sửa thì tạo Phiên bản mới",
  brandHasQuote: "Nhãn này đã có báo giá — dùng nút Phiên bản mới trên bản mới nhất",
  brandArchived: "Nhãn này đã ẩn — hiện lại nhãn trước khi tạo báo giá",
  notLatest: "Chỉ tạo phiên bản mới từ bản mới nhất của nhãn — tải lại trang",
  confirmedNoNewVersion: "Khách đã xác nhận báo giá này — không tạo phiên bản mới được",
  versionTaken: "Vừa có người tạo phiên bản mới cho nhãn này — tải lại trang",
  fileRequired: "Chọn file báo giá",
  fileInvalid: "File không hợp lệ — tải file lên hoặc dán link bắt đầu bằng http:// hoặc https://",
  // OGS-211 (spec mục 7, AC4): đúng nguyên văn Mockup V6.3.
  wrongVersion: "Phiên bản khách xác nhận khác bản đã duyệt và đã gửi. Không mở bước sau, không tạo việc Finance.",
  notSent: "Báo giá chưa gửi khách — chưa lưu được xác nhận",
  superseded: "Báo giá này đã có phiên bản mới — chưa lưu được xác nhận",
  confirmVersionInvalid: "Phiên bản khách xác nhận phải là số nguyên từ 1",
  confirmDateInvalid: "Ngày khách xác nhận không hợp lệ",
  confirmDateFuture: "Ngày khách xác nhận không được sau hôm nay",
  confirmBeforeSent: "Ngày khách xác nhận ({confirmed}) trước ngày gửi báo giá ({sent}) — kiểm lại ngày",
  confirmerRequired: "Nhập tên người xác nhận phía khách",
  confirmerTooLong: "Tên người xác nhận tối đa 200 ký tự",
  evidenceRequired: "Tải file bằng chứng khách xác nhận",
  noHrFinSpace: "Chưa có space HR & FIN để tạo việc Soạn phụ lục — nhờ Quản trị tạo space trước",
  activeMissing: "Khách chưa chuyển sang Active vì còn thiếu: {missing}",
  activeNoStatus: "Danh mục trạng thái hồ sơ chưa có Active — khách giữ trạng thái cũ",
  customerHasConfirmed: "Khách đã xác nhận báo giá — không xoá được khách (giữ dấu xác nhận của khách)",
  spaceHasConfirmed: "Có khách đã xác nhận báo giá ở đây — không xoá được (giữ dấu xác nhận của khách)",
} as const;

export const quoteWrongStatusMessage = (status: QuoteStatusValue): string => QUOTE_MSG.wrongStatus.replace("{status}", QUOTE_STATUS_LABEL[status]);
/** Câu báo khách xác nhận sai phiên bản (OGS-211: câu cố định theo Mockup — số phiên bản đã thấy ngay trên form). */
export const quoteWrongVersionMessage = (): string => QUOTE_MSG.wrongVersion;
export const quoteActiveMissingMessage = (missing: readonly string[]): string => QUOTE_MSG.activeMissing.replace("{missing}", missing.join(", "));

export const quoteNotFound = () => new QuoteError(QUOTE_MSG.notFound, 404);
export const quoteForbidden = () => new QuoteError(QUOTE_MSG.forbidden, 403);
export const quoteConflict = (message: string) => new QuoteError(message, 409);
export const quoteUnprocessable = (message: string) => new QuoteError(message, 422);
export const quoteBadRequest = (message: string) => new QuoteError(message, 400);

// ---------- Xác nhận của khách ----------

export const quoteConfirmBeforeSentMessage = (confirmedYmd: string, sentYmd: string): string =>
  QUOTE_MSG.confirmBeforeSent.replace("{confirmed}", formatVnDate(confirmedYmd)).replace("{sent}", formatVnDate(sentYmd));

/**
 * Lý do KHÔNG nhận xác nhận (null = nhận): báo giá phải Đã gửi khách, phiên bản khách xác nhận phải đúng phiên bản của báo giá (spec mục 9)
 * và ngày khách xác nhận không trước ngày gửi (so theo ngày lịch VN). Gọi sau khi đã biết báo giá chưa có xác nhận.
 */
export function confirmProblem(
  quote: { status: QuoteStatusValue; version: number; sentAt?: Date | null },
  confirmedVersion: number,
  confirmedAt?: Date,
): string | null {
  if (quote.status === "SUPERSEDED") return QUOTE_MSG.superseded;
  if (quote.status !== "SENT") return QUOTE_MSG.notSent;
  if (confirmedVersion !== quote.version) return quoteWrongVersionMessage();
  if (confirmedAt && quote.sentAt && vnYmdOf(confirmedAt) < vnYmdOf(quote.sentAt)) {
    return quoteConfirmBeforeSentMessage(vnYmdOf(confirmedAt), vnYmdOf(quote.sentAt));
  }
  return null;
}

// ---------- Đọc thân yêu cầu (snake_case, như /api/v1/tasks) ----------

export type Parsed<T> = { value: T } | { error: string };

const FILE_URL_MAX = 2000;
export const CONFIRMER_NAME_MAX = 200;

/**
 * Link file báo giá / bằng chứng: http(s), tối đa 2000 ký tự. File trên kho của Ogs OS (R2) thì phải là file tải lên cho ĐÚNG nhãn này
 * (`<r2Base>/quotes/<brandId>-…` — route /api/upload-quote); link ngoài (Google Drive…) nhận nguyên.
 */
export function cleanQuoteFileUrl(raw: unknown, ctx: { r2Base: string; brandId: string }): Parsed<string> {
  if (raw === undefined || raw === null || (typeof raw === "string" && !raw.trim())) return { error: QUOTE_MSG.fileRequired };
  if (typeof raw !== "string") return { error: QUOTE_MSG.fileInvalid };
  const value = raw.trim();
  if (value.length > FILE_URL_MAX) return { error: QUOTE_MSG.fileInvalid };
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return { error: QUOTE_MSG.fileInvalid };
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return { error: QUOTE_MSG.fileInvalid };
  const base = ctx.r2Base.replace(/\/+$/, "");
  if (base && value.startsWith(`${base}/`)) {
    const key = value.slice(base.length + 1);
    const prefix = quoteUploadKeyPrefix(ctx.brandId);
    if (!key.startsWith(prefix) || !/^\d+-[A-Za-z0-9._-]+$/.test(key.slice(prefix.length))) return { error: QUOTE_MSG.fileInvalid };
  }
  return { value };
}

/** Tiền tố key R2 của file báo giá / bằng chứng của 1 nhãn. */
export const quoteUploadKeyPrefix = (brandId: string): string => `quotes/${brandId}-`;

function unknownField(body: Record<string, unknown>, allowed: readonly string[]): string | null {
  const extra = Object.keys(body).find((k) => !allowed.includes(k));
  return extra ? `Trường không hỗ trợ: ${extra}` : null;
}

/** POST /brands/<id>/quotes, POST /quotes/<id>/new-version, PATCH /quotes/<id>: { file_url }. */
export function parseQuoteFileBody(body: Record<string, unknown>, ctx: { r2Base: string; brandId: string }, opts: { optional?: boolean } = {}): Parsed<{ fileUrl: string | null }> {
  const extra = unknownField(body, ["file_url"]);
  if (extra) return { error: extra };
  if (opts.optional && (body.file_url === undefined || body.file_url === null || body.file_url === "")) return { value: { fileUrl: null } };
  const file = cleanQuoteFileUrl(body.file_url, ctx);
  return "error" in file ? file : { value: { fileUrl: file.value } };
}

export interface ConfirmBody {
  confirmedVersion: number;
  confirmedAt: Date;
  confirmerName: string;
  evidenceUrl: string;
}

const YMD = /^\d{4}-\d{2}-\d{2}$/;

/** Ngày khách xác nhận: "YYYY-MM-DD" (lưu 00:00 giờ VN) hoặc thời điểm ISO. */
export function parseConfirmedAt(raw: unknown): Date | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const v = raw.trim();
  if (YMD.test(v)) {
    const at = new Date(`${v}T00:00:00+07:00`);
    // "2026-02-30" → Date tự lăn sang tháng sau → so lại ngày để chặn.
    return !Number.isNaN(at.getTime()) && vnYmdOf(at) === v ? at : null;
  }
  const at = new Date(v);
  return Number.isNaN(at.getTime()) ? null : at;
}

/**
 * POST /quotes/<id>/confirm: { confirmed_version, confirmed_at, confirmer_name, evidence_url }. Ngày khách xác nhận không được sau hôm nay
 * (giờ VN, `ctx.now` — mặc định lúc gọi); không trước ngày gửi thì kiểm ở confirmProblem (cần báo giá).
 */
export function parseConfirmBody(body: Record<string, unknown>, ctx: { r2Base: string; brandId: string; now?: Date }): Parsed<ConfirmBody> {
  const extra = unknownField(body, ["confirmed_version", "confirmed_at", "confirmer_name", "evidence_url"]);
  if (extra) return { error: extra };
  const rawVersion = body.confirmed_version;
  const confirmedVersion = typeof rawVersion === "string" && /^\d+$/.test(rawVersion.trim()) ? Number(rawVersion) : rawVersion;
  if (typeof confirmedVersion !== "number" || !Number.isInteger(confirmedVersion) || confirmedVersion < 1 || confirmedVersion > 1_000_000) {
    return { error: QUOTE_MSG.confirmVersionInvalid };
  }
  const confirmedAt = parseConfirmedAt(body.confirmed_at);
  if (!confirmedAt) return { error: QUOTE_MSG.confirmDateInvalid };
  if (vnYmdOf(confirmedAt) > vnYmdOf(ctx.now ?? new Date())) return { error: QUOTE_MSG.confirmDateFuture };
  const confirmerName = typeof body.confirmer_name === "string" ? body.confirmer_name.replace(/\s+/g, " ").trim() : "";
  if (!confirmerName) return { error: QUOTE_MSG.confirmerRequired };
  if (confirmerName.length > CONFIRMER_NAME_MAX) return { error: QUOTE_MSG.confirmerTooLong };
  if (body.evidence_url === undefined || body.evidence_url === null || body.evidence_url === "") return { error: QUOTE_MSG.evidenceRequired };
  const evidence = cleanQuoteFileUrl(body.evidence_url, ctx);
  if ("error" in evidence) return { error: evidence.error === QUOTE_MSG.fileRequired ? QUOTE_MSG.evidenceRequired : evidence.error };
  return { value: { confirmedVersion, confirmedAt, confirmerName, evidenceUrl: evidence.value } };
}

// ---------- Ngày ----------

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

/** Ngày lịch VN "YYYY-MM-DD" của 1 thời điểm. */
export function vnYmdOf(at: Date): string {
  return new Date(at.getTime() + VN_OFFSET_MS).toISOString().slice(0, 10);
}

/** Cộng `days` ngày làm việc (bỏ thứ Bảy, Chủ nhật; chưa tính ngày lễ) vào ngày "YYYY-MM-DD". */
export function addWorkingDays(ymd: string, days: number): string {
  const d = new Date(`${ymd}T00:00:00Z`);
  let left = days;
  while (left > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    const dow = d.getUTCDay();
    if (dow !== 0 && dow !== 6) left -= 1;
  }
  return d.toISOString().slice(0, 10);
}

/** Hạn việc Soạn phụ lục: 3 ngày làm việc kể từ ngày lưu xác nhận (spec mục 11). */
export const APPENDIX_DUE_WORKING_DAYS = 3;

// ---------- Việc Soạn phụ lục ----------

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

const formatVnDate = (ymd: string) => ymd.split("-").reverse().join("/");

export function appendixTaskTitle(customerName: string, brandName: string, version: number): string {
  return `Soạn phụ lục — ${customerName} · ${brandName} · báo giá v${version}`.slice(0, 500);
}

/** Mô tả (HTML) của việc Soạn phụ lục: khách, nhãn, link báo giá + phiên bản, người xác nhận, bằng chứng. */
export function appendixTaskDescription(m: {
  customerName: string;
  brandName: string;
  version: number;
  quoteHref: string;
  fileUrl: string;
  confirmedYmd: string;
  confirmerName: string;
  evidenceUrl: string;
}): string {
  const link = (href: string, text: string) => `<a href="${escapeHtml(href)}">${escapeHtml(text)}</a>`;
  return [
    `<p>Khách: ${link(m.quoteHref, m.customerName)} · Nhãn: ${escapeHtml(m.brandName)}</p>`,
    `<p>Báo giá phiên bản ${m.version}: ${link(m.fileUrl, `File báo giá v${m.version}`)}</p>`,
    `<p>Khách xác nhận ngày ${escapeHtml(formatVnDate(m.confirmedYmd))} — người xác nhận: ${escapeHtml(m.confirmerName)}</p>`,
    `<p>Bằng chứng xác nhận: ${link(m.evidenceUrl, m.evidenceUrl)}</p>`,
  ].join("");
}

/** Link mở khối Báo giá ở hồ sơ khách. */
export const quoteProfileHref = (spaceId: string, customerId: string, quoteId: string): string =>
  `/spaces/${spaceId}/customers/${customerId}#quote-${quoteId}`;

// ---------- Lịch sử thay đổi của khách ----------

/** Trường của dòng lịch sử khách (CustomerChangeLog.field) cho mọi việc của báo giá — hiện cả dòng "Báo giá: …". */
export const CUSTOMER_QUOTE_FIELD = "quote";

/** Chữ 1 dòng lịch sử (lưu vào newValue, tối đa 1000 ký tự). */
export function quoteLogText(brandName: string, version: number, text: string): string {
  return `${brandName} v${version} — ${text}`.slice(0, 1000);
}

export const QUOTE_LOG = {
  created: "tạo báo giá (Nháp)",
  newVersion: "tạo phiên bản mới (Nháp), bản v{old} → Đã thay thế",
  fileChanged: "đổi file báo giá",
  confirmed: "khách xác nhận ({name}), sinh việc Soạn phụ lục",
  rejected: "từ chối lưu xác nhận: {reason}",
  notActive: "khách chưa chuyển Active — {reason}",
} as const;

// ---------- Dữ liệu trả về (snake_case) ----------

export interface QuoteRowSource {
  id: string;
  clientId: string;
  brandId: string;
  version: number;
  fileUrl: string;
  status: QuoteStatusValue;
  createdAt: Date;
  sentAt: Date | null;
  mgrApprovedAt: Date | null;
  ceoApprovedAt: Date | null;
  createdBy: { id: string; name: string } | null;
  mgrApprovedBy: { id: string; name: string } | null;
  ceoApprovedBy: { id: string; name: string } | null;
  confirmation: ConfirmationSource | null;
}

export interface ConfirmationSource {
  id: string;
  quoteId: string;
  confirmedVersion: number;
  confirmedAt: Date;
  confirmerName: string;
  evidenceUrl: string | null;
  result: string;
  appendixTaskId: string | null;
  createdAt: Date;
  recordedBy: { id: string; name: string } | null;
}

const iso = (d: Date | null) => (d ? d.toISOString() : null);
const person = (p: { id: string; name: string } | null) => (p ? { id: p.id, name: p.name } : null);

export function confirmationDto(c: ConfirmationSource) {
  return {
    id: c.id,
    quote_id: c.quoteId,
    confirmed_version: c.confirmedVersion,
    confirmed_at: c.confirmedAt.toISOString(),
    confirmer_name: c.confirmerName,
    evidence_url: c.evidenceUrl,
    recorded_by: person(c.recordedBy),
    result: c.result === "VALID" ? "hop_le" : "sai_phien_ban",
    appendix_task_id: c.appendixTaskId,
    created_at: c.createdAt.toISOString(),
  };
}

export function quoteDto(q: QuoteRowSource) {
  return {
    id: q.id,
    client_id: q.clientId,
    brand_id: q.brandId,
    version: q.version,
    file_url: q.fileUrl,
    status: q.status,
    status_label: QUOTE_STATUS_LABEL[q.status],
    read_only: isQuoteReadOnly(q.status),
    created_by: person(q.createdBy),
    created_at: q.createdAt.toISOString(),
    mgr_approved_by: person(q.mgrApprovedBy),
    mgr_approved_at: iso(q.mgrApprovedAt),
    ceo_approved_by: person(q.ceoApprovedBy),
    ceo_approved_at: iso(q.ceoApprovedAt),
    sent_at: iso(q.sentAt),
    confirmation: q.confirmation ? confirmationDto(q.confirmation) : null,
  };
}
export type QuoteDto = ReturnType<typeof quoteDto>;
