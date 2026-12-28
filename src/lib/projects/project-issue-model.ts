// OGS-368 — luật cấp mã PRJ MỚI (Anna chốt ở OGS-366): báo giá CEO đã duyệt + link email khách đồng ý ĐÚNG phiên bản báo giá đó → cấp PRJ ở
// Status HĐ «Chuẩn bị», phụ lục «Chưa soạn», đúng 1 việc «Soạn phụ lục». KHÔNG cần phụ lục đã ký. Có PRJ KHÔNG có nghĩa là đã duyệt ngân
// sách, đã ghi doanh thu hay được chi tiền. Luật THUẦN (không import db) dùng chung: kho ghi (project-issue-store.ts), lớp máy chủ
// (project-issue-server.ts — API POST /api/v1/projects có client_id, Gia hạn POST /api/v1/projects/<id>/renew), giao diện và test.
//
//  - Báo giá dùng được = CEO đã duyệt (ceo_approved_at có, trạng thái CEO đã duyệt / Đã gửi khách / Khách xác nhận) và là phiên bản ĐANG
//    dùng của Nhãn (không phải bản Đã thay thế). Phiên bản người dùng thấy trên form (quote_version) phải khớp → sai thì báo phiên bản đúng.
//  - Link email: ai gửi cũng được, chỉ kiểm link http(s).
//  - 1 xác nhận báo giá = 1 PRJ (khoá duy nhất space_project.quote_confirmation_id): đã cấp → chặn, báo PRJ đã cấp (AC3).
//  - Project nội bộ (không có Client) không qua luật này (POST /api/v1/projects không có client_id → createProject như cũ).

import { ActionError } from "@/lib/action-error";
import { cleanYmd } from "@/lib/annexes/annex-model";

/** Status HĐ của mọi PRJ cấp theo luật mới (Anna chốt Q2: thêm vào Status HĐ, không tạo ô mới). */
export const PROJECT_PREPARING_STATUS = "Chuẩn bị";

/** Tên người xác nhận ghi vào xác nhận báo giá khi cấp PRJ bằng link email (ai gửi email cũng được — spec mục 9). */
export const EMAIL_CONFIRMER_NAME = "Email khách đồng ý (Tạo dự án)";

export class ProjectIssueError extends ActionError {
  constructor(
    message: string,
    readonly httpStatus: number,
    /** Ô bị lỗi (tên trường API) — form hiện câu lỗi ngay dưới ô đó. */
    readonly field: ProjectIssueField | null = null,
  ) {
    super(message);
  }
}

export const PROJECT_ISSUE_MSG = {
  forbidden: "Chỉ CEO và Tài chính tạo được dự án có Khách",
  bodyInvalid: "Dữ liệu gửi lên không hợp lệ",
  clientRequired: "Chọn Khách",
  clientNotFound: "Không tìm thấy Khách",
  brandRequired: "Chọn Nhãn của Khách",
  brandNotFound: "Không tìm thấy Nhãn",
  brandOtherClient: "Nhãn không thuộc Khách đã chọn",
  nameRequired: "Nhập tên dự án",
  nameTooLong: "Tên dự án tối đa 160 ký tự",
  serviceRequired: "Chọn dịch vụ",
  serviceNotFound: "Dịch vụ không tồn tại — chọn lại",
  picRequired: "Chọn PIC",
  picNotFound: "PIC không tồn tại hoặc không ở không gian của Khách — chọn lại",
  dateInvalid: "Ngày không hợp lệ (YYYY-MM-DD)",
  periodOrder: "Ngày kết thúc phải từ ngày bắt đầu trở đi",
  quoteRequired: "Chọn báo giá CEO đã duyệt",
  quoteNotFound: "Không tìm thấy báo giá",
  quoteOtherBrand: "Báo giá không thuộc Nhãn đã chọn",
  quoteVersionRequired: "Thiếu phiên bản báo giá — chọn lại báo giá",
  quoteNotApproved: "Báo giá v{version} chưa được CEO duyệt — chọn phiên bản CEO đã duyệt (đúng là v{right})",
  quoteNotApprovedNone: "Báo giá v{version} chưa được CEO duyệt — Nhãn này chưa có phiên bản CEO đã duyệt",
  quoteWrongVersion: "Sai phiên bản báo giá — phiên bản CEO đã duyệt đúng là v{right}",
  quoteWrongVersionNone: "Sai phiên bản báo giá — Nhãn này chưa có phiên bản CEO đã duyệt",
  emailRequired: "Cần link email khách đồng ý báo giá",
  emailInvalid: "Link email phải bắt đầu bằng http:// hoặc https://",
  alreadyIssued: "Xác nhận báo giá v{version} đã cấp {project} — không tạo PRJ thứ 2",
} as const;

export const projectIssueError = (message: string, status: number, field: ProjectIssueField | null = null) => new ProjectIssueError(message, status, field);

const fill = (template: string, values: Record<string, string | number>): string =>
  Object.entries(values).reduce((out, [k, v]) => out.split(`{${k}}`).join(String(v)), template);

export const alreadyIssuedMessage = (version: number, project: string): string => fill(PROJECT_ISSUE_MSG.alreadyIssued, { version, project });

// ---------- Thân yêu cầu ----------

export const CLIENT_PROJECT_FIELDS = [
  "client_id",
  "brand_id",
  "name",
  "service_category_id",
  "owner_id",
  "start_date",
  "end_date",
  "quote_id",
  "quote_version",
  "email_url",
] as const;
export type ProjectIssueField = (typeof CLIENT_PROJECT_FIELDS)[number] | "services";

export interface ClientProjectInput {
  clientId: string;
  brandId: string;
  name: string;
  serviceId: string;
  ownerId: string;
  /** YYYY-MM-DD; null = hôm nay (giờ VN). */
  startDate: string | null;
  endDate: string | null;
  quoteId: string;
  quoteVersion: number;
  emailUrl: string;
}

export type Parsed<T> = { value: T } | { error: string; field: ProjectIssueField | null };

const ID_RE = /^[a-z0-9]{1,30}$/i;
const EMAIL_URL_MAX = 2000;
export const PROJECT_NAME_MAX = 160;

function cleanId(raw: unknown): string | null | undefined {
  if (raw === undefined || raw === null || raw === "") return null;
  if (typeof raw !== "string" || !ID_RE.test(raw.trim())) return undefined;
  return raw.trim();
}

/** Link email khách đồng ý: bắt buộc, http(s), tối đa 2000 ký tự. Ai gửi cũng được (không kiểm tên miền). */
export function cleanEmailUrl(raw: unknown): { value: string } | { error: string } {
  if (raw === undefined || raw === null || (typeof raw === "string" && !raw.trim())) return { error: PROJECT_ISSUE_MSG.emailRequired };
  if (typeof raw !== "string") return { error: PROJECT_ISSUE_MSG.emailInvalid };
  const value = raw.trim();
  if (value.length > EMAIL_URL_MAX) return { error: PROJECT_ISSUE_MSG.emailInvalid };
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return { error: PROJECT_ISSUE_MSG.emailInvalid };
  } catch {
    return { error: PROJECT_ISSUE_MSG.emailInvalid };
  }
  return { value };
}

/** Phiên bản báo giá gửi lên (số nguyên ≥ 1; chuỗi số cũng nhận). */
export function cleanQuoteVersion(raw: unknown): number | null {
  const v = typeof raw === "string" && /^\d+$/.test(raw.trim()) ? Number(raw) : raw;
  return typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 1_000_000 ? v : null;
}

/** Phần báo giá + email (dùng chung cho Tạo Project và Gia hạn). Thứ tự lỗi = thứ tự ô trên form. */
export function parseQuoteEvidence(body: Record<string, unknown>): Parsed<{ quoteId: string; quoteVersion: number; emailUrl: string }> {
  const quoteId = cleanId(body.quote_id);
  if (quoteId === undefined) return { error: PROJECT_ISSUE_MSG.quoteNotFound, field: "quote_id" };
  if (quoteId === null) return { error: PROJECT_ISSUE_MSG.quoteRequired, field: "quote_id" };
  const quoteVersion = cleanQuoteVersion(body.quote_version);
  if (quoteVersion === null) return { error: PROJECT_ISSUE_MSG.quoteVersionRequired, field: "quote_id" };
  const email = cleanEmailUrl(body.email_url);
  if ("error" in email) return { error: email.error, field: "email_url" };
  return { value: { quoteId, quoteVersion, emailUrl: email.value } };
}

/**
 * POST /api/v1/projects có client_id: { client_id, brand_id, name, service_category_id, owner_id, start_date?, end_date?, quote_id, quote_version,
 * email_url }. Trường lạ → 400. Báo lỗi theo thứ tự ô trên form (mục 7).
 */
export function parseClientProjectBody(body: Record<string, unknown>): Parsed<ClientProjectInput> {
  if (Object.keys(body).some((k) => !(CLIENT_PROJECT_FIELDS as readonly string[]).includes(k))) return { error: PROJECT_ISSUE_MSG.bodyInvalid, field: null };
  const clientId = cleanId(body.client_id);
  if (clientId === undefined) return { error: PROJECT_ISSUE_MSG.clientNotFound, field: "client_id" };
  if (clientId === null) return { error: PROJECT_ISSUE_MSG.clientRequired, field: "client_id" };
  const brandId = cleanId(body.brand_id);
  if (brandId === undefined) return { error: PROJECT_ISSUE_MSG.brandNotFound, field: "brand_id" };
  if (brandId === null) return { error: PROJECT_ISSUE_MSG.brandRequired, field: "brand_id" };
  const name = typeof body.name === "string" ? body.name.replace(/\s+/g, " ").trim() : "";
  if (!name) return { error: PROJECT_ISSUE_MSG.nameRequired, field: "name" };
  if (name.length > PROJECT_NAME_MAX) return { error: PROJECT_ISSUE_MSG.nameTooLong, field: "name" };
  const serviceId = cleanId(body.service_category_id);
  if (serviceId === undefined) return { error: PROJECT_ISSUE_MSG.serviceNotFound, field: "service_category_id" };
  if (serviceId === null) return { error: PROJECT_ISSUE_MSG.serviceRequired, field: "service_category_id" };
  const ownerId = cleanId(body.owner_id);
  if (ownerId === undefined) return { error: PROJECT_ISSUE_MSG.picNotFound, field: "owner_id" };
  if (ownerId === null) return { error: PROJECT_ISSUE_MSG.picRequired, field: "owner_id" };
  const startDate = cleanYmd(body.start_date);
  if (startDate === undefined) return { error: PROJECT_ISSUE_MSG.dateInvalid, field: "start_date" };
  const endDate = cleanYmd(body.end_date);
  if (endDate === undefined) return { error: PROJECT_ISSUE_MSG.dateInvalid, field: "end_date" };
  if (startDate && endDate && endDate < startDate) return { error: PROJECT_ISSUE_MSG.periodOrder, field: "end_date" };
  const evidence = parseQuoteEvidence(body);
  if ("error" in evidence) return evidence;
  return { value: { clientId, brandId, name, serviceId, ownerId, startDate, endDate, ...evidence.value } };
}

// ---------- Báo giá dùng được ----------

/** Trạng thái báo giá đã qua CEO duyệt (từ đây khoá file — OGS-176). Đã thay thế = có phiên bản mới hơn → không dùng. */
export const QUOTE_USABLE_STATUSES = ["CEO_APPROVED", "SENT", "CONFIRMED"] as const;

export interface IssueQuoteFacts {
  id: string;
  version: number;
  status: string;
  ceoApprovedAt: Date | null;
  brandId: string;
  clientId: string;
}

export const isQuoteCeoApproved = (q: Pick<IssueQuoteFacts, "status" | "ceoApprovedAt">): boolean =>
  !!q.ceoApprovedAt && (QUOTE_USABLE_STATUSES as readonly string[]).includes(q.status);

/** Phiên bản CEO đã duyệt đang dùng của Nhãn (bản mới nhất còn dùng được) — null = chưa có. */
export function rightQuoteVersion(quotes: readonly Pick<IssueQuoteFacts, "version" | "status" | "ceoApprovedAt">[]): number | null {
  const usable = quotes.filter(isQuoteCeoApproved).map((q) => q.version);
  return usable.length ? Math.max(...usable) : null;
}

export type QuoteIssueDecision = { kind: "issue" } | { kind: "error"; message: string; status: number; field: ProjectIssueField };

/**
 * Báo giá chọn được để cấp PRJ không (AC2, AC3). `brandQuotes` = mọi phiên bản của Nhãn (để báo phiên bản đúng); `requestedVersion` =
 * phiên bản người dùng thấy trên form; `issuedProject` = PRJ đã cấp theo xác nhận của báo giá này (null = chưa).
 */
export function quoteIssueDecision(input: {
  quote: IssueQuoteFacts | null;
  brandId: string;
  requestedVersion: number;
  brandQuotes: readonly Pick<IssueQuoteFacts, "version" | "status" | "ceoApprovedAt">[];
  issuedProject: { code: string | null; name: string } | null;
}): QuoteIssueDecision {
  const { quote } = input;
  if (!quote) return { kind: "error", message: PROJECT_ISSUE_MSG.quoteNotFound, status: 404, field: "quote_id" };
  if (quote.brandId !== input.brandId) return { kind: "error", message: PROJECT_ISSUE_MSG.quoteOtherBrand, status: 422, field: "quote_id" };
  const right = rightQuoteVersion(input.brandQuotes);
  // Chưa qua CEO duyệt (bản Đã thay thế từng được CEO duyệt → báo sai phiên bản ở dưới).
  if (!quote.ceoApprovedAt || (!isQuoteCeoApproved(quote) && quote.status !== "SUPERSEDED")) {
    const message = right ? fill(PROJECT_ISSUE_MSG.quoteNotApproved, { version: quote.version, right }) : fill(PROJECT_ISSUE_MSG.quoteNotApprovedNone, { version: quote.version });
    return { kind: "error", message, status: 422, field: "quote_id" };
  }
  if (quote.version !== right || input.requestedVersion !== quote.version) {
    const message = right ? fill(PROJECT_ISSUE_MSG.quoteWrongVersion, { right }) : PROJECT_ISSUE_MSG.quoteWrongVersionNone;
    return { kind: "error", message, status: 422, field: "quote_id" };
  }
  if (input.issuedProject) {
    return { kind: "error", message: alreadyIssuedMessage(quote.version, input.issuedProject.code ?? input.issuedProject.name), status: 409, field: "quote_id" };
  }
  return { kind: "issue" };
}
