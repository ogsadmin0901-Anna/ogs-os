// OGS-177 — Phụ lục V6.3, file hai bên ký và Cấp PRJ; OGS-368 — PRJ cấp theo báo giá CEO đã duyệt + email khách đồng ý, phụ lục theo dõi SAU
// trong Project (nhóm Hợp đồng & Phụ lục). Luật THUẦN (không import db) dùng chung: API /api/v1/annexes/*, /api/v1/contracts/<id>/issue-project,
// server action màn Finance (src/actions/finance-annexes.ts), kho ghi (annex-store.ts) và test (annex-model.test.ts).
//
// Phụ lục (OGS-368, Anna chốt): 6 trạng thái Chưa soạn · Đang soạn · Đã gửi khách · Chờ ký · Đã ký · Không áp dụng. Chuyển tự do giữa các
// bước, TRỪ «Đã gửi khách» chỉ khi CEO đã duyệt phụ lục (dự án qua Pmax: = đã gửi Pmax). Mỗi lần đổi (trạng thái, PIC soạn, ngày gửi /
// follow-up / ký, link nháp / bản ký, số) ghi lịch sử. CEO duyệt = trường riêng (người + lúc), không phải 1 trạng thái. Mã PRJ không đổi
// khi phụ lục đổi trạng thái. KHÔNG còn cấp PRJ mới từ phụ lục / hợp đồng: nút Cấp PRJ cũ chỉ còn cho phụ lục CŨ «Đã ký» chưa có PRJ
// (phụ lục mới luôn sinh cùng PRJ). Mỗi phụ lục / hợp đồng đúng 1 PRJ: khoá duy nhất trên DB (space_project.annex_id / contract_id,
// annexes.project_id).
//
// Quyền (OGS-177 mục 8, giữ): Finance = vai trò kế toán có finance.manage; CEO (role "ceo" hoặc Quản trị) dự phòng mọi bước; duyệt chỉ CEO;
// xem: Finance (finance.view), CEO, Quản trị. Tài khoản bot chỉ xem. Phụ lục gắn PRJ: sửa theo quyền sửa Project (annex-server.ts).

import { ActionError } from "@/lib/action-error";
import type { ContractStatus } from "@/lib/finance/finance-catalog";

// ---------- Trạng thái ----------

export const ANNEX_STATUSES = ["NOT_STARTED", "DRAFTING", "SENT", "WAITING_SIGN", "SIGNED", "NOT_APPLICABLE"] as const;
export type AnnexStatusValue = (typeof ANNEX_STATUSES)[number];

/** Trạng thái mặc định khi cấp PRJ (OGS-368 mục 5). */
export const ANNEX_DEFAULT_STATUS: AnnexStatusValue = "NOT_STARTED";

/** Tên trạng thái (API trả kèm `status_label`; giao diện dùng bản dịch `components.finance.annexes.status.<mã>`). */
export const ANNEX_STATUS_LABEL: Record<AnnexStatusValue, string> = {
  NOT_STARTED: "Chưa soạn",
  DRAFTING: "Đang soạn",
  SENT: "Đã gửi khách",
  WAITING_SIGN: "Chờ ký",
  SIGNED: "Đã ký",
  NOT_APPLICABLE: "Không áp dụng",
};

/**
 * Trạng thái cũ (OGS-177, 5 bước) → trạng thái mới — ĐÚNG bảng của file prisma/sql/2026-12-29-ogs368-prj-quote-annex.sql (Anna duyệt bản
 * xem trước). Đọc qua annexStatusOf để dòng cũ (file SQL chưa chạy) vẫn hiện đúng.
 */
export const LEGACY_ANNEX_STATUS_MAP: Readonly<Record<string, AnnexStatusValue>> = {
  DRAFT: "DRAFTING",
  SUBMITTED: "DRAFTING",
  CEO_APPROVED: "DRAFTING",
  PROJECT_ISSUED: "SIGNED",
};

export const isAnnexStatus = (v: unknown): v is AnnexStatusValue => typeof v === "string" && (ANNEX_STATUSES as readonly string[]).includes(v);

/** Giá trị lưu DB (kể cả giá trị cũ) → 1 trong 6 trạng thái. Giá trị lạ → Đang soạn. */
export function annexStatusOf(raw: string): AnnexStatusValue {
  if (isAnnexStatus(raw)) return raw;
  return LEGACY_ANNEX_STATUS_MAP[raw] ?? "DRAFTING";
}

/** Giá trị lưu DB ứng với 1 trạng thái (lọc danh sách: gồm cả giá trị cũ cùng nghĩa — file SQL chưa chạy vẫn lọc đúng). */
export function annexStoredStatuses(status: AnnexStatusValue): string[] {
  return [status, ...Object.entries(LEGACY_ANNEX_STATUS_MAP).flatMap(([old, now]) => (now === status ? [old] : []))];
}

/** Status HĐ của PRJ khi Cấp PRJ theo phụ lục CŨ «Đã ký» (OGS-177 AC5 — giữ cho dữ liệu cũ). PRJ mới theo báo giá: «Chuẩn bị». */
export const ISSUED_CONTRACT_STATUS: ContractStatus = "Đang thực hiện";

// ---------- Hành động ----------

export type AnnexAction = "view" | "edit" | "ceo-approve" | "issue-project";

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

/**
 * Người gọi được làm `action` không. `edit` ở đây = phụ lục CHƯA gắn PRJ (dữ liệu cũ, màn Finance); phụ lục gắn PRJ sửa theo quyền sửa
 * Project (annex-server.ts). `issue-project` = quyền Cấp PRJ (CEO / Finance) — dùng chung cho Tạo Project có Client (OGS-368 mục 8).
 */
export function annexCan(actor: AnnexActor, action: AnnexAction): boolean {
  switch (action) {
    case "view":
      return actor.ceo || actor.financeView;
    case "ceo-approve":
      return actor.ceo;
    case "edit":
    case "issue-project":
      return !actor.bot && (actor.ceo || actor.financeManage);
  }
}

/** Các nút người gọi thấy (giao diện ẩn nút không có quyền; máy chủ vẫn kiểm lại). */
export function annexAbilities(actor: AnnexActor): Record<Exclude<AnnexAction, "view">, boolean> {
  return {
    edit: annexCan(actor, "edit"),
    "ceo-approve": annexCan(actor, "ceo-approve"),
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
  numberTaken: "Số phụ lục đã tồn tại",
  numberTooLong: "Số phụ lục tối đa 60 ký tự",
  brandNotFound: "Không tìm thấy nhãn của khách",
  fileInvalid: "File không hợp lệ — tải file lên hoặc dán link bắt đầu bằng http:// hoặc https://",
  signedFileRequired: "Cần file hai bên ký",
  unknownField: "Trường không hỗ trợ: {field}",
  projectLinkNotAllowed: "Không gắn phụ lục / hợp đồng khi tạo dự án — dự án khách tạo theo báo giá CEO đã duyệt + email khách đồng ý",
  contractIssuedLocked: "Hợp đồng đã cấp PRJ — không đổi dự án hay loại hợp đồng được",
  oldAnnexContract: "Hợp đồng loại Phụ lục cũ — tải file hai bên ký ở hợp đồng gốc",
  // OGS-368
  createRetired: "Phụ lục mới sinh cùng dự án — tạo dự án (báo giá CEO đã duyệt + email khách đồng ý), rồi theo dõi phụ lục trong dự án",
  legacyIssueOnly: "Nút Cấp PRJ chỉ còn cho phụ lục cũ «Đã ký» chưa có PRJ — PRJ mới tạo ở Tạo dự án (báo giá CEO đã duyệt + email khách đồng ý)",
  contractIssueRetired: "Không còn cấp PRJ từ hợp đồng — tạo ở Tạo dự án (báo giá CEO đã duyệt + email khách đồng ý)",
  sentNeedsCeo: "Phụ lục chưa được CEO duyệt — chưa chuyển sang «Đã gửi khách» được",
  statusInvalid: "Trạng thái phụ lục không hợp lệ",
  dateInvalid: "Ngày không hợp lệ (YYYY-MM-DD)",
  picNotFound: "PIC soạn không tồn tại — chọn lại",
  alreadyApproved: "Phụ lục đã được CEO duyệt",
  nothingToSave: "Không có gì thay đổi",
} as const;

export const annexNotFound = () => new AnnexError(ANNEX_MSG.notFound, 404);
export const contractNotFound = () => new AnnexError(ANNEX_MSG.contractNotFound, 404);
export const annexForbidden = () => new AnnexError(ANNEX_MSG.forbidden, 403);
export const annexConflict = (message: string) => new AnnexError(message, 409);
export const annexUnprocessable = (message: string) => new AnnexError(message, 422);
export const annexBadRequest = (message: string) => new AnnexError(message, 400);

// ---------- Đổi trạng thái (OGS-368 mục 5) ----------

/** Lý do không đổi được sang `to` (null = được). Chuyển tự do, trừ «Đã gửi khách» khi CEO chưa duyệt phụ lục (AC4). */
export function annexStatusChangeProblem(to: AnnexStatusValue, ceoApproved: boolean): string | null {
  if (to === "SENT" && !ceoApproved) return ANNEX_MSG.sentNeedsCeo;
  return null;
}

// ---------- Cấp PRJ theo cách cũ ----------

export type IssueDecision = { kind: "existing"; projectId: string } | { kind: "issue" } | { kind: "error"; message: string; status: number };

/**
 * Cấp PRJ theo phụ lục — CHỈ phụ lục cũ «Đã ký» chưa có PRJ (OGS-368 Q3: không còn cấp PRJ mới từ phụ lục). Đã có PRJ → trả lại PRJ đó
 * (bấm 2 lần); khác → 422.
 */
export function annexIssueDecision(annex: { status: string; signedFileUrl: string | null; projectId: string | null }): IssueDecision {
  if (annex.projectId) return { kind: "existing", projectId: annex.projectId };
  if (annexStatusOf(annex.status) !== "SIGNED" || !annex.signedFileUrl) return { kind: "error", message: ANNEX_MSG.legacyIssueOnly, status: 422 };
  return { kind: "issue" };
}

/** Nút Cấp PRJ cũ hiện cho phụ lục này không (phụ lục cũ «Đã ký», có link bản ký, chưa có PRJ). */
export const canIssueLegacyAnnex = (annex: { status: string; signedFileUrl: string | null; projectId: string | null }): boolean =>
  annexIssueDecision(annex).kind === "issue";

/**
 * Cấp PRJ theo hợp đồng (OGS-177 AC4) — OGS-368: không còn cấp mới. Hợp đồng đã cấp (contract_id) hoặc đã gắn dự án theo cách cũ → trả lại
 * dự án đó; còn lại → 422.
 */
export function contractIssueDecision(contract: { projectId: string | null; issuedProjectId: string | null }): IssueDecision {
  if (contract.issuedProjectId) return { kind: "existing", projectId: contract.issuedProjectId };
  if (contract.projectId) return { kind: "existing", projectId: contract.projectId };
  return { kind: "error", message: ANNEX_MSG.contractIssueRetired, status: 422 };
}

/** Hợp đồng đã cấp PRJ: form sửa không được đổi dự án / đổi sang Phụ lục (null = được). */
export function contractEditProblem(issuedProjectId: string | null, next: { kind: string; projectId: string | null }): string | null {
  if (!issuedProjectId) return null;
  return next.kind !== "CONTRACT" || next.projectId !== issuedProjectId ? ANNEX_MSG.contractIssuedLocked : null;
}

// ---------- Tên dự án cấp ra ----------

export const PROJECT_NAME_MAX = 160;

/** Tên PRJ = "<Khách> · <Nhãn> — <Phụ lục số … | Báo giá v… | tên hợp đồng>" (cắt 160 ký tự). */
export function issuedProjectName(
  customerName: string,
  brandName: string,
  source: { annexNumber: string } | { contractTitle: string } | { quoteVersion: number },
): string {
  const tail = "annexNumber" in source ? `Phụ lục ${source.annexNumber}` : "quoteVersion" in source ? `Báo giá v${source.quoteVersion}` : source.contractTitle;
  const name = `${customerName.trim()} · ${brandName.trim()} — ${tail.trim()}`.replace(/\s+/g, " ");
  return name.length > PROJECT_NAME_MAX ? `${name.slice(0, PROJECT_NAME_MAX - 1)}…` : name;
}

// ---------- Đọc thân yêu cầu (snake_case) ----------

export type Parsed<T> = { value: T } | { error: string };

export const ANNEX_NUMBER_MAX = 60;
const FILE_URL_MAX = 2000;
const ID_RE = /^[a-z0-9]{1,30}$/i;
const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Tiền tố key R2 của file phụ lục (bản nháp + bản ký) / file hợp đồng hai bên ký. */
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

/** Ngày "YYYY-MM-DD" hợp lệ (null = trống, undefined = sai). */
export function cleanYmd(raw: unknown): string | null | undefined {
  if (raw === undefined || raw === null || raw === "") return null;
  if (typeof raw !== "string" || !YMD_RE.test(raw)) return undefined;
  const d = new Date(`${raw}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== raw ? undefined : raw;
}

/** Số phụ lục: bỏ khoảng trắng thừa, trống = chưa có số (PRJ mới), tối đa 60 ký tự. */
export function cleanAnnexNumber(raw: unknown): Parsed<string | null> {
  const value = typeof raw === "string" ? raw.replace(/\s+/g, " ").trim() : "";
  if (!value) return { value: null };
  if (value.length > ANNEX_NUMBER_MAX) return { error: ANNEX_MSG.numberTooLong };
  return { value };
}

/** Các ô của nhóm Hợp đồng & Phụ lục (OGS-368 mục 7) — tên trường API (snake_case) → tên lưu. */
export const ANNEX_TRACK_FIELDS = {
  status: "status",
  number: "number",
  draft_pic_id: "draftPicId",
  sent_date: "sentDate",
  follow_up_date: "followUpDate",
  signed_date: "signedDate",
  draft_url: "finalFileUrl",
  signed_url: "signedFileUrl",
} as const;
export type AnnexTrackKey = (typeof ANNEX_TRACK_FIELDS)[keyof typeof ANNEX_TRACK_FIELDS];

/** Giá trị nhóm Hợp đồng & Phụ lục (ngày = "YYYY-MM-DD"; null = trống). */
export interface AnnexTrackValues {
  status: AnnexStatusValue;
  number: string | null;
  draftPicId: string | null;
  sentDate: string | null;
  followUpDate: string | null;
  signedDate: string | null;
  finalFileUrl: string | null;
  signedFileUrl: string | null;
}

export type AnnexTrackPatch = Partial<AnnexTrackValues>;

/** PATCH /annexes/<id> (+ server action nhóm Hợp đồng & Phụ lục): chỉ trường gửi lên; trường lạ / giá trị sai → lỗi. */
export function parseAnnexTrackBody(body: Record<string, unknown>, ctx: { r2Base: string; filePrefix: string }): Parsed<AnnexTrackPatch> {
  const extra = unknownField(body, Object.keys(ANNEX_TRACK_FIELDS));
  if (extra) return { error: extra };
  const out: AnnexTrackPatch = {};
  if (body.status !== undefined) {
    if (!isAnnexStatus(body.status)) return { error: ANNEX_MSG.statusInvalid };
    out.status = body.status;
  }
  if (body.number !== undefined) {
    const n = cleanAnnexNumber(body.number);
    if ("error" in n) return n;
    out.number = n.value;
  }
  if (body.draft_pic_id !== undefined) {
    const raw = body.draft_pic_id;
    if (raw === null || raw === "") out.draftPicId = null;
    else if (typeof raw === "string" && ID_RE.test(raw.trim())) out.draftPicId = raw.trim();
    else return { error: ANNEX_MSG.picNotFound };
  }
  for (const [field, key] of [
    ["sent_date", "sentDate"],
    ["follow_up_date", "followUpDate"],
    ["signed_date", "signedDate"],
  ] as const) {
    if (body[field] === undefined) continue;
    const v = cleanYmd(body[field]);
    if (v === undefined) return { error: ANNEX_MSG.dateInvalid };
    out[key] = v;
  }
  for (const [field, key] of [
    ["draft_url", "finalFileUrl"],
    ["signed_url", "signedFileUrl"],
  ] as const) {
    if (body[field] === undefined) continue;
    const f = cleanSignFileUrl(body[field], { r2Base: ctx.r2Base, prefix: ctx.filePrefix });
    if (f && "error" in f) return f;
    out[key] = f ? f.value : null;
  }
  return { value: out };
}

/** Tên trường của 1 dòng lịch sử (annex_history.field) — chữ hiển thị: messages `components.finance.annexTrack.field.<mã>`. */
export const ANNEX_HISTORY_FIELDS = ["status", "number", "draftPicId", "sentDate", "followUpDate", "signedDate", "finalFileUrl", "signedFileUrl", "ceoApproved"] as const;
export type AnnexHistoryField = (typeof ANNEX_HISTORY_FIELDS)[number];

export interface AnnexHistoryChange {
  field: AnnexTrackKey;
  oldValue: string | null;
  newValue: string | null;
}

/** Trường thật sự đổi (so giá trị cũ) — mỗi trường 1 dòng lịch sử; trường gửi lên giống giá trị cũ thì bỏ. */
export function annexTrackChanges(before: AnnexTrackValues, patch: AnnexTrackPatch): AnnexHistoryChange[] {
  const out: AnnexHistoryChange[] = [];
  for (const key of Object.keys(patch) as AnnexTrackKey[]) {
    const next = patch[key];
    if (next === undefined) continue;
    const prev = before[key];
    if ((prev ?? null) === (next ?? null)) continue;
    out.push({ field: key, oldValue: prev ?? null, newValue: next ?? null });
  }
  return out;
}

/** POST /contracts/<id>/signed-file (tải file ký hợp đồng): { signed_file_url } — thiếu file → "Cần file hai bên ký". */
export function parseSignedFileBody(body: Record<string, unknown>, ctx: { r2Base: string; prefix: string }): Parsed<{ signedFileUrl: string }> {
  const extra = unknownField(body, ["signed_file_url"]);
  if (extra) return { error: extra };
  const f = cleanSignFileUrl(body.signed_file_url, ctx);
  if (!f) return { error: ANNEX_MSG.signedFileRequired };
  return "error" in f ? f : { value: { signedFileUrl: f.value } };
}

// ---------- Việc trước ký gắn vào PRJ ----------

export const EPIC_TYPE = "Epic";

/**
 * Việc trước ký được gắn vào PRJ khi cấp (OGS-177 Q4, OGS-368 AC5): việc của ĐÚNG Khách + Nhãn, chưa thuộc dự án nào (chưa có việc cha),
 * không phải Deal / Epic, nằm cùng nơi lưu (space Clients của khách) với PRJ — luật hiện có chỉ cho việc thuộc dự án cùng space.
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
  number: string | null;
  /** Giá trị lưu DB (kể cả giá trị cũ) — DTO đổi qua annexStatusOf. */
  status: string;
  clientId: string;
  brandId: string;
  quoteId: string | null;
  sourceTaskId: string | null;
  finalFileUrl: string | null;
  ceoApprovedAt: Date | null;
  signedFileUrl: string | null;
  signedAt: Date | null;
  sentDate: Date | null;
  followUpDate: Date | null;
  signedDate: Date | null;
  projectId: string | null;
  createdAt: Date;
  updatedAt: Date;
  client: { id: string; name: string; code: string | null };
  brand: { id: string; name: string };
  quote: { id: string; version: number; fileUrl: string } | null;
  sourceTask: { id: string; title: string; code: string | null } | null;
  ceoApprovedBy: { id: string; name: string } | null;
  draftPic: { id: string; name: string } | null;
  createdBy: { id: string; name: string } | null;
  project: ProjectRefSource | null;
}

const iso = (d: Date | null) => (d ? d.toISOString() : null);
const ymd = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const person = (p: { id: string; name: string } | null) => (p ? { id: p.id, name: p.name } : null);

/** Giá trị nhóm Hợp đồng & Phụ lục của 1 phụ lục (so lịch sử / hiện form). */
export function annexTrackValuesOf(a: Pick<AnnexRowSource, "status" | "number" | "finalFileUrl" | "signedFileUrl" | "sentDate" | "followUpDate" | "signedDate"> & { draftPicId: string | null }): AnnexTrackValues {
  return {
    status: annexStatusOf(a.status),
    number: a.number,
    draftPicId: a.draftPicId,
    sentDate: ymd(a.sentDate),
    followUpDate: ymd(a.followUpDate),
    signedDate: ymd(a.signedDate),
    finalFileUrl: a.finalFileUrl,
    signedFileUrl: a.signedFileUrl,
  };
}

/** Link mở PRJ. */
export const projectHrefOf = (p: { id: string; spaceId: string }): string => `/spaces/${p.spaceId}/projects/${p.id}`;

/** Link mở nhóm Hợp đồng & Phụ lục của PRJ (tab Phụ lục & file). */
export const projectAnnexHrefOf = (p: { id: string; spaceId: string }): string => `${projectHrefOf(p)}?tab=annex-files`;

export function projectRefDto(p: ProjectRefSource) {
  return { id: p.id, code: p.projectCode, name: p.name, contract_status: p.contractStatus, href: projectHrefOf(p) };
}
export type ProjectRefDto = ReturnType<typeof projectRefDto>;

export function annexDto(a: AnnexRowSource) {
  const status = annexStatusOf(a.status);
  return {
    id: a.id,
    number: a.number,
    status,
    status_label: ANNEX_STATUS_LABEL[status],
    client_id: a.clientId,
    client: { id: a.client.id, name: a.client.name, code: a.client.code },
    brand_id: a.brandId,
    brand: { id: a.brand.id, name: a.brand.name },
    quote_id: a.quoteId,
    quote: a.quote ? { id: a.quote.id, version: a.quote.version, file_url: a.quote.fileUrl } : null,
    source_task_id: a.sourceTaskId,
    source_task: a.sourceTask,
    draft_pic: person(a.draftPic),
    draft_url: a.finalFileUrl,
    signed_url: a.signedFileUrl,
    sent_date: ymd(a.sentDate),
    follow_up_date: ymd(a.followUpDate),
    signed_date: ymd(a.signedDate),
    ceo_approved_at: iso(a.ceoApprovedAt),
    ceo_approved_by: person(a.ceoApprovedBy),
    signed_at: iso(a.signedAt),
    project_id: a.projectId,
    project: a.project ? projectRefDto(a.project) : null,
    /** Nút Cấp PRJ cũ (phụ lục cũ «Đã ký» chưa có PRJ). */
    legacy_issue: canIssueLegacyAnnex(a),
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
