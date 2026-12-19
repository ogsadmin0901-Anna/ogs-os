// OGS-177 — Phụ lục V6.3, file hai bên ký và Cấp PRJ. Luật THUẦN (không import db) dùng chung: API /api/v1/annexes/*, /api/v1/contracts/<id>/
// issue-project, server action của màn Finance (src/actions/finance-annexes.ts), kho ghi (annex-store.ts) và test (annex-model.test.ts).
//
// Luồng phụ lục: Nháp → (submit, Finance) Chờ CEO duyệt → (ceo-approve, CEO) CEO đã duyệt → (signed-file, Finance) Đã ký → (issue-project,
// Finance / CEO) Đã cấp PRJ. Chỉ sửa nội dung khi Nháp. Hợp đồng không có phụ lục: tải file hai bên ký → Cấp PRJ (chọn Nhãn nếu hợp đồng
// chưa có). Mỗi phụ lục / hợp đồng đúng 1 PRJ: khoá duy nhất trên DB (space_project.annex_id / contract_id, annexes.project_id); cấp lại
// → trả về PRJ đã có. Hợp đồng đã gắn dự án theo cách cũ → coi như đã cấp.
//
// Quyền (spec mục 8): Finance = vai trò kế toán có finance.manage; CEO (role "ceo" hoặc Quản trị) dự phòng mọi bước; duyệt chỉ CEO; xem:
// Finance (finance.view), CEO, Quản trị. Tài khoản bot chỉ xem.

import { ActionError } from "@/lib/action-error";
import type { ContractStatus } from "@/lib/finance/finance-catalog";

// ---------- Trạng thái ----------

export const ANNEX_STATUSES = ["DRAFT", "SUBMITTED", "CEO_APPROVED", "SIGNED", "PROJECT_ISSUED"] as const;
export type AnnexStatusValue = (typeof ANNEX_STATUSES)[number];

/** Tên trạng thái (API trả kèm `status_label`; giao diện dùng bản dịch `components.finance.annexes.status.<mã>`). */
export const ANNEX_STATUS_LABEL: Record<AnnexStatusValue, string> = {
  DRAFT: "Nháp",
  SUBMITTED: "Chờ CEO duyệt",
  CEO_APPROVED: "CEO đã duyệt",
  SIGNED: "Đã ký",
  PROJECT_ISSUED: "Đã cấp PRJ",
};

export const isAnnexStatus = (v: unknown): v is AnnexStatusValue => typeof v === "string" && (ANNEX_STATUSES as readonly string[]).includes(v);

/** Chỉ sửa nội dung (số, khách, nhãn, báo giá, file final) khi Nháp. */
export const isAnnexEditable = (status: AnnexStatusValue): boolean => status === "DRAFT";

/** Status HĐ của PRJ khi cấp (spec mục 6 / AC5). */
export const ISSUED_CONTRACT_STATUS: ContractStatus = "Đang thực hiện";

// ---------- Hành động ----------

export const ANNEX_STEP_ACTIONS = ["submit", "ceo-approve"] as const;
export type AnnexStepAction = (typeof ANNEX_STEP_ACTIONS)[number];
export type AnnexAction = "view" | "create" | "edit" | AnnexStepAction | "signed-file" | "issue-project";

export const isAnnexStepAction = (v: unknown): v is AnnexStepAction => typeof v === "string" && (ANNEX_STEP_ACTIONS as readonly string[]).includes(v);

/** Bước chuyển (spec mục 5). */
export const ANNEX_STEPS: Record<AnnexStepAction | "signed-file" | "issue-project", { from: AnnexStatusValue; to: AnnexStatusValue }> = {
  submit: { from: "DRAFT", to: "SUBMITTED" },
  "ceo-approve": { from: "SUBMITTED", to: "CEO_APPROVED" },
  "signed-file": { from: "CEO_APPROVED", to: "SIGNED" },
  "issue-project": { from: "SIGNED", to: "PROJECT_ISSUED" },
};

// ---------- Người gọi ----------

export interface AnnexActor {
  userId: string;
  /** CEO hoặc Quản trị (phạm vi xem "all" của OGS-174), không phải bot. */
  ceo: boolean;
  /** finance.manage (vai trò kế toán). */
  financeManage: boolean;
  /** finance.view hoặc finance.manage. */
  financeView: boolean;
  bot: boolean;
}

export function annexActorOf(input: { userId: string; ceoScope: boolean; isBot: boolean; financeView: boolean; financeManage: boolean }): AnnexActor {
  if (input.isBot) return { userId: input.userId, ceo: false, financeManage: false, financeView: input.financeView || input.financeManage, bot: true };
  return {
    userId: input.userId,
    ceo: input.ceoScope,
    financeManage: input.financeManage,
    financeView: input.financeView || input.financeManage,
    bot: false,
  };
}

/** Người gọi được làm `action` không (spec mục 8). Áp cho cả phụ lục lẫn Tải file ký / Cấp PRJ của hợp đồng. */
export function annexCan(actor: AnnexActor, action: AnnexAction): boolean {
  switch (action) {
    case "view":
      return actor.ceo || actor.financeView;
    case "ceo-approve":
      return actor.ceo;
    case "create":
    case "edit":
    case "submit":
    case "signed-file":
    case "issue-project":
      return !actor.bot && (actor.ceo || actor.financeManage);
  }
}

/** Các nút người gọi thấy (giao diện ẩn nút không có quyền; máy chủ vẫn kiểm lại). */
export function annexAbilities(actor: AnnexActor): Record<Exclude<AnnexAction, "view">, boolean> {
  return {
    create: annexCan(actor, "create"),
    edit: annexCan(actor, "edit"),
    submit: annexCan(actor, "submit"),
    "ceo-approve": annexCan(actor, "ceo-approve"),
    "signed-file": annexCan(actor, "signed-file"),
    "issue-project": annexCan(actor, "issue-project"),
  };
}
export type AnnexAbilities = ReturnType<typeof annexAbilities>;

// ---------- Câu báo + mã HTTP ----------

/** Lỗi nghiệp vụ có mã HTTP riêng (API /api/v1 đọc `httpStatus`; server action hiện câu như ActionError thường). */
export class AnnexError extends ActionError {
  constructor(
    message: string,
    readonly httpStatus: number,
  ) {
    super(message);
  }
}

export const ANNEX_MSG = {
  notFound: "Không tìm thấy phụ lục",
  contractNotFound: "Không tìm thấy hợp đồng",
  forbidden: "Bạn không có quyền làm thao tác này với phụ lục / hợp đồng",
  ceoOnly: "Chỉ CEO duyệt được phụ lục",
  wrongStatus: "Phụ lục đang ở trạng thái “{status}” — không làm được thao tác này, tải lại trang",
  readOnly: "Phụ lục đã trình CEO — chỉ sửa được khi còn Nháp",
  numberTaken: "Số phụ lục đã tồn tại",
  numberRequired: "Nhập số phụ lục",
  numberTooLong: "Số phụ lục tối đa 60 ký tự",
  brandRequired: "Chọn Nhãn của khách",
  brandNotFound: "Không tìm thấy nhãn của khách",
  brandArchived: "Nhãn này đã ẩn — hiện lại nhãn trước khi soạn phụ lục",
  clientMismatch: "Nhãn không thuộc khách đã chọn",
  quoteNotFound: "Không tìm thấy báo giá",
  quoteMismatch: "Báo giá không thuộc nhãn đã chọn",
  sourceTaskNotFound: "Không tìm thấy việc Soạn phụ lục",
  sourceTaskMismatch: "Việc Soạn phụ lục không thuộc khách / nhãn đã chọn",
  finalFileRequired: "Tải file phụ lục bản cuối trước khi trình CEO",
  fileInvalid: "File không hợp lệ — tải file lên hoặc dán link bắt đầu bằng http:// hoặc https://",
  signedFileRequired: "Cần file hai bên ký",
  oldAnnexContract: "Hợp đồng loại Phụ lục cũ không cấp PRJ được — cấp theo hợp đồng gốc hoặc phụ lục V6.3",
  contractBrandRequired: "Hợp đồng chưa có Nhãn — chọn Nhãn khi Cấp PRJ",
  contractIssuedLocked: "Hợp đồng đã cấp PRJ — không đổi dự án hay loại hợp đồng được",
  unknownField: "Trường không hỗ trợ: {field}",
  projectLinkNotAllowed: "Dự án theo phụ lục / hợp đồng chỉ cấp bằng nút Cấp PRJ",
} as const;

export const annexWrongStatusMessage = (status: AnnexStatusValue): string => ANNEX_MSG.wrongStatus.replace("{status}", ANNEX_STATUS_LABEL[status]);

export const annexNotFound = () => new AnnexError(ANNEX_MSG.notFound, 404);
export const contractNotFound = () => new AnnexError(ANNEX_MSG.contractNotFound, 404);
export const annexForbidden = () => new AnnexError(ANNEX_MSG.forbidden, 403);
export const annexConflict = (message: string) => new AnnexError(message, 409);
export const annexUnprocessable = (message: string) => new AnnexError(message, 422);
export const annexBadRequest = (message: string) => new AnnexError(message, 400);

// ---------- Điều kiện bước ----------

/** Lý do không chuyển được bước (null = được). Sai trạng thái → 422 (spec mục 9). */
export function annexStepProblem(status: AnnexStatusValue, action: keyof typeof ANNEX_STEPS): string | null {
  return status === ANNEX_STEPS[action].from ? null : annexWrongStatusMessage(status);
}

/** Trình CEO: phải có số, khách, nhãn, file final (spec mục 5). */
export function submitProblem(annex: { status: AnnexStatusValue; number: string; clientId: string | null; brandId: string | null; finalFileUrl: string | null }): string | null {
  const step = annexStepProblem(annex.status, "submit");
  if (step) return step;
  if (!annex.number.trim()) return ANNEX_MSG.numberRequired;
  if (!annex.clientId || !annex.brandId) return ANNEX_MSG.brandRequired;
  if (!annex.finalFileUrl) return ANNEX_MSG.finalFileRequired;
  return null;
}

export type IssueDecision = { kind: "existing"; projectId: string } | { kind: "issue" } | { kind: "error"; message: string; status: number };

/**
 * Cấp PRJ theo phụ lục: đã có PRJ → trả lại PRJ đó (bấm 2 lần); chưa có file ký → 422 "Cần file hai bên ký" (AC2); chưa ở Đã ký → 422.
 */
export function annexIssueDecision(annex: { status: AnnexStatusValue; signedFileUrl: string | null; projectId: string | null }): IssueDecision {
  if (annex.projectId) return { kind: "existing", projectId: annex.projectId };
  if (!annex.signedFileUrl) return { kind: "error", message: ANNEX_MSG.signedFileRequired, status: 422 };
  const step = annexStepProblem(annex.status, "issue-project");
  if (step) return { kind: "error", message: step, status: 422 };
  return { kind: "issue" };
}

/**
 * Cấp PRJ theo hợp đồng (không có phụ lục — AC4): hợp đồng loại Phụ lục cũ → 422; đã cấp (contract_id) hoặc đã gắn dự án theo cách cũ
 * → trả lại dự án đó; chưa có file ký → 422; chưa chọn Nhãn → 422.
 */
export function contractIssueDecision(
  contract: { kind: string; projectId: string | null; issuedProjectId: string | null; signedFileUrl: string | null },
  brandId: string | null,
): IssueDecision {
  if (contract.kind !== "CONTRACT") return { kind: "error", message: ANNEX_MSG.oldAnnexContract, status: 422 };
  if (contract.issuedProjectId) return { kind: "existing", projectId: contract.issuedProjectId };
  if (contract.projectId) return { kind: "existing", projectId: contract.projectId };
  if (!contract.signedFileUrl) return { kind: "error", message: ANNEX_MSG.signedFileRequired, status: 422 };
  if (!brandId) return { kind: "error", message: ANNEX_MSG.contractBrandRequired, status: 422 };
  return { kind: "issue" };
}

/** Hợp đồng đã cấp PRJ: form sửa không được đổi dự án / đổi sang Phụ lục (null = được). */
export function contractEditProblem(issuedProjectId: string | null, next: { kind: string; projectId: string | null }): string | null {
  if (!issuedProjectId) return null;
  return next.kind !== "CONTRACT" || next.projectId !== issuedProjectId ? ANNEX_MSG.contractIssuedLocked : null;
}

// ---------- Tên dự án cấp ra ----------

export const PROJECT_NAME_MAX = 160;

/** Tên PRJ = "<Khách> · <Nhãn> — <Phụ lục số … | tên hợp đồng>" (cắt 160 ký tự). */
export function issuedProjectName(customerName: string, brandName: string, source: { annexNumber: string } | { contractTitle: string }): string {
  const tail = "annexNumber" in source ? `Phụ lục ${source.annexNumber}` : source.contractTitle;
  const name = `${customerName.trim()} · ${brandName.trim()} — ${tail.trim()}`.replace(/\s+/g, " ");
  return name.length > PROJECT_NAME_MAX ? `${name.slice(0, PROJECT_NAME_MAX - 1)}…` : name;
}

// ---------- Đọc thân yêu cầu (snake_case) ----------

export type Parsed<T> = { value: T } | { error: string };

export const ANNEX_NUMBER_MAX = 60;
const FILE_URL_MAX = 2000;
const ID_RE = /^[a-z0-9]{1,30}$/i;

/** Tiền tố key R2 của file phụ lục (final + hai bên ký) / file hợp đồng hai bên ký. */
export const annexUploadKeyPrefix = (annexId: string): string => `annexes/${annexId}-`;
export const contractSignedKeyPrefix = (contractId: string): string => `contracts-signed/${contractId}-`;

/**
 * Link file: http(s), tối đa 2000 ký tự. File trên kho của Ogs OS (R2) phải là file tải lên cho ĐÚNG phụ lục / hợp đồng này
 * (`<r2Base>/<prefix><ms>-<tên>`); link ngoài (Google Drive…) nhận nguyên.
 */
export function cleanSignFileUrl(raw: unknown, ctx: { r2Base: string; prefix: string }): Parsed<string> | null {
  if (raw === undefined || raw === null || (typeof raw === "string" && !raw.trim())) return null;
  if (typeof raw !== "string") return { error: ANNEX_MSG.fileInvalid };
  const value = raw.trim();
  if (value.length > FILE_URL_MAX) return { error: ANNEX_MSG.fileInvalid };
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return { error: ANNEX_MSG.fileInvalid };
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return { error: ANNEX_MSG.fileInvalid };
  const base = ctx.r2Base.replace(/\/+$/, "");
  if (base && value.startsWith(`${base}/`)) {
    const key = value.slice(base.length + 1);
    if (!key.startsWith(ctx.prefix) || !/^\d+-[A-Za-z0-9._-]+$/.test(key.slice(ctx.prefix.length))) return { error: ANNEX_MSG.fileInvalid };
  }
  return { value };
}

function unknownField(body: Record<string, unknown>, allowed: readonly string[]): string | null {
  const extra = Object.keys(body).find((k) => !allowed.includes(k));
  return extra ? ANNEX_MSG.unknownField.replace("{field}", extra) : null;
}

function optionalId(raw: unknown): Parsed<string | null> {
  if (raw === undefined || raw === null || raw === "") return { value: null };
  if (typeof raw !== "string" || !ID_RE.test(raw.trim())) return { error: "invalid" };
  return { value: raw.trim() };
}

/** Số phụ lục: bỏ khoảng trắng thừa, bắt buộc, tối đa 60 ký tự. */
export function cleanAnnexNumber(raw: unknown): Parsed<string> {
  const value = typeof raw === "string" ? raw.replace(/\s+/g, " ").trim() : "";
  if (!value) return { error: ANNEX_MSG.numberRequired };
  if (value.length > ANNEX_NUMBER_MAX) return { error: ANNEX_MSG.numberTooLong };
  return { value };
}

export interface AnnexDraftInput {
  number?: string;
  clientId?: string | null;
  brandId?: string;
  quoteId?: string | null;
  sourceTaskId?: string | null;
  /** null = xoá file final. */
  finalFileUrl?: string | null;
}

export const ANNEX_DRAFT_FIELDS = ["number", "client_id", "brand_id", "quote_id", "source_task_id", "final_file_url"] as const;

/**
 * Tạo (`partial` = false: bắt buộc số + nhãn, hoặc việc nguồn để tự điền nhãn) / sửa nháp (`partial` = true: chỉ trường gửi lên).
 * File final kiểm theo phụ lục (`filePrefix`) — lúc tạo chưa có id nên chỉ nhận link ngoài / file kho đã có id.
 */
export function parseAnnexDraftBody(
  body: Record<string, unknown>,
  ctx: { r2Base: string; filePrefix: string | null },
  opts: { partial: boolean },
): Parsed<AnnexDraftInput> {
  const extra = unknownField(body, ANNEX_DRAFT_FIELDS);
  if (extra) return { error: extra };
  const out: AnnexDraftInput = {};
  if (!opts.partial || body.number !== undefined) {
    const n = cleanAnnexNumber(body.number);
    if ("error" in n) return n;
    out.number = n.value;
  }
  for (const [field, key] of [
    ["client_id", "clientId"],
    ["quote_id", "quoteId"],
    ["source_task_id", "sourceTaskId"],
  ] as const) {
    if (body[field] === undefined) continue;
    const v = optionalId(body[field]);
    if ("error" in v) return { error: field === "quote_id" ? ANNEX_MSG.quoteNotFound : field === "source_task_id" ? ANNEX_MSG.sourceTaskNotFound : ANNEX_MSG.clientMismatch };
    out[key] = v.value;
  }
  if (body.brand_id !== undefined) {
    const v = optionalId(body.brand_id);
    if ("error" in v) return { error: ANNEX_MSG.brandNotFound };
    if (!v.value) return { error: ANNEX_MSG.brandRequired };
    out.brandId = v.value;
  } else if (!opts.partial && !out.sourceTaskId) {
    return { error: ANNEX_MSG.brandRequired };
  }
  if (body.final_file_url !== undefined) {
    const f = cleanSignFileUrl(body.final_file_url, { r2Base: ctx.r2Base, prefix: ctx.filePrefix ?? "\u0000" });
    if (f && "error" in f) return f;
    out.finalFileUrl = f ? f.value : null;
  }
  return { value: out };
}

/** POST /annexes/<id>/signed-file, tải file ký hợp đồng: { signed_file_url } — thiếu file → "Cần file hai bên ký". */
export function parseSignedFileBody(body: Record<string, unknown>, ctx: { r2Base: string; prefix: string }): Parsed<{ signedFileUrl: string }> {
  const extra = unknownField(body, ["signed_file_url"]);
  if (extra) return { error: extra };
  const f = cleanSignFileUrl(body.signed_file_url, ctx);
  if (!f) return { error: ANNEX_MSG.signedFileRequired };
  return "error" in f ? f : { value: { signedFileUrl: f.value } };
}

/** POST /contracts/<id>/issue-project: { brand_id } (khi hợp đồng chưa có Nhãn). */
export function parseContractIssueBody(body: Record<string, unknown>): Parsed<{ brandId: string | null }> {
  const extra = unknownField(body, ["brand_id"]);
  if (extra) return { error: extra };
  const v = optionalId(body.brand_id);
  if ("error" in v) return { error: ANNEX_MSG.brandNotFound };
  return { value: { brandId: v.value } };
}

// ---------- Việc trước ký gắn vào PRJ ----------

export const EPIC_TYPE = "Epic";

/**
 * Việc trước ký được gắn vào PRJ khi cấp (spec Q4 — PO chọn A, áp hẹp): việc của ĐÚNG Khách + Nhãn nguồn, chưa thuộc dự án nào (chưa có
 * việc cha), không phải Deal / Epic, nằm cùng nơi lưu (space Clients của khách) với PRJ — luật hiện có chỉ cho việc thuộc dự án cùng space.
 * Chỉ đổi việc cha (= Epic chung của PRJ); mã việc, file, lịch sử duyệt, quyền xem giữ nguyên.
 */
export function preSignTaskWhere(input: { spaceId: string; customerId: string; brandId: string }) {
  return {
    spaceId: input.spaceId,
    brandId: input.brandId,
    parentId: null,
    dealCode: null,
    crmCustomerLinks: { some: { customerId: input.customerId } },
    OR: [{ typeId: null }, { workItemType: { name: { not: EPIC_TYPE } } }],
  };
}

// ---------- Dữ liệu trả về (snake_case) ----------

export interface ProjectRefSource {
  id: string;
  spaceId: string;
  name: string;
  projectCode: string | null;
  contractStatus: string | null;
}

export interface AnnexRowSource {
  id: string;
  number: string;
  status: AnnexStatusValue;
  clientId: string;
  brandId: string;
  quoteId: string | null;
  sourceTaskId: string | null;
  finalFileUrl: string | null;
  ceoApprovedAt: Date | null;
  signedFileUrl: string | null;
  signedAt: Date | null;
  projectId: string | null;
  createdAt: Date;
  updatedAt: Date;
  client: { id: string; name: string; code: string | null };
  brand: { id: string; name: string };
  quote: { id: string; version: number; fileUrl: string } | null;
  sourceTask: { id: string; title: string; code: string | null } | null;
  ceoApprovedBy: { id: string; name: string } | null;
  createdBy: { id: string; name: string } | null;
  project: ProjectRefSource | null;
}

const iso = (d: Date | null) => (d ? d.toISOString() : null);
const person = (p: { id: string; name: string } | null) => (p ? { id: p.id, name: p.name } : null);

/** Link mở PRJ. */
export const projectHrefOf = (p: { id: string; spaceId: string }): string => `/spaces/${p.spaceId}/projects/${p.id}`;

export function projectRefDto(p: ProjectRefSource) {
  return { id: p.id, code: p.projectCode, name: p.name, contract_status: p.contractStatus, href: projectHrefOf(p) };
}
export type ProjectRefDto = ReturnType<typeof projectRefDto>;

export function annexDto(a: AnnexRowSource) {
  return {
    id: a.id,
    number: a.number,
    status: a.status,
    status_label: ANNEX_STATUS_LABEL[a.status],
    editable: isAnnexEditable(a.status),
    client_id: a.clientId,
    client: { id: a.client.id, name: a.client.name, code: a.client.code },
    brand_id: a.brandId,
    brand: { id: a.brand.id, name: a.brand.name },
    quote_id: a.quoteId,
    quote: a.quote ? { id: a.quote.id, version: a.quote.version, file_url: a.quote.fileUrl } : null,
    source_task_id: a.sourceTaskId,
    source_task: a.sourceTask,
    final_file_url: a.finalFileUrl,
    ceo_approved_at: iso(a.ceoApprovedAt),
    ceo_approved_by: person(a.ceoApprovedBy),
    signed_file_url: a.signedFileUrl,
    signed_at: iso(a.signedAt),
    project_id: a.projectId,
    project: a.project ? projectRefDto(a.project) : null,
    created_by: person(a.createdBy),
    created_at: a.createdAt.toISOString(),
    updated_at: a.updatedAt.toISOString(),
  };
}
export type AnnexDto = ReturnType<typeof annexDto>;

/** Kết quả Cấp PRJ: `created` = lần cấp đầu (201); false = trả lại PRJ đã có (200). */
export interface IssueResult {
  created: boolean;
  project: ProjectRefDto;
  /** Số việc trước ký vừa gắn vào PRJ (0 khi trả lại PRJ đã có). */
  attached_tasks: number;
}
