// OGS-212 — Dự án khách (PRJ cấp từ phụ lục / hợp đồng — OGS-216; theo báo giá + email — OGS-368): nội dung 4 tab (W26) + Đóng / Gia hạn (W21,
// form W20). Luật THUẦN (không import db) dùng chung máy chủ (client-project-server.ts, API /api/v1/projects/<id>/close|renew), giao diện và
// test (client-project-model.test.ts).
//
//  - Status HĐ của PRJ thêm "Đã kết thúc" (en "Ended") — chỉ cho dự án, KHÔNG thêm vào danh mục Status của hợp đồng (CONTRACT_STATUSES).
//  - Đóng: Đang thực hiện / Đang nghiệm thu / Tạm dừng (chữ cũ) / Hoàn thành / Đã thanh lý → Đã kết thúc (CEO, Finance — quyền Cấp PRJ hiện có). Đã kết thúc → không
//    đổi, báo đã kết thúc (lượt này không mở lại). Việc còn mở giữ nguyên. PRJ Đã kết thúc không thêm được ngân sách tháng mới.
//  - Gia hạn (OGS-368 — không có luồng riêng, Anna chốt Q2 OGS-366): đi đúng luật Tạo Project — báo giá CEO đã duyệt đúng phiên bản + link
//    email khách đồng ý, cùng Nhãn (và Khách) với PRJ cũ; KHÔNG cần phụ lục đã ký. Cấp PRJ mới («Chuẩn bị», phụ lục «Chưa soạn», việc «Soạn
//    phụ lục») qua project-issue-store.ts, nối PRJ tiền nhiệm, chép Dịch vụ + PIC (không chép Giá trị, việc, công nợ, thu chi, hợp đồng…).
//    Mỗi PRJ tối đa 1 PRJ kế nhiệm (khoá duy nhất predecessor_project_id là chốt cuối). Gia hạn không đổi Status của PRJ cũ.
//  - Số liệu: Còn phải thu = Giá trị HĐ − Đã thu (không âm). Số ngày chạy = từ ngày bắt đầu tới hôm nay (giờ VN), tính cả ngày bắt đầu.

import { ActionError } from "@/lib/action-error";
import { CONTRACT_STATUSES, CONTRACT_STATUS_CODE, type AnyContractStatus } from "@/lib/finance/finance-catalog";
import type { Ymd } from "@/lib/calendar-time";
import type { ProjectIssuedFrom } from "@/lib/projects/project-tabs";
import { PROJECT_PREPARING_STATUS, parseQuoteEvidence, type ProjectIssueField } from "@/lib/projects/project-issue-model";

// ---------- Status HĐ ----------

export const PROJECT_ENDED_STATUS = "Đã kết thúc";
export type ProjectContractStatus = AnyContractStatus | typeof PROJECT_ENDED_STATUS | typeof PROJECT_PREPARING_STATUS;

/**
 * 11 chữ Status HĐ của dự án (CHECK space_project_contract_status_chk — prisma/sql/2026-12-29-ogs368-prj-quote-annex.sql): «Chuẩn bị»
 * (OGS-368 — PRJ cấp theo báo giá + email) + 8 chữ chọn được của hợp đồng + "Tạm dừng" (chữ cũ, dữ liệu cũ còn) + "Đã kết thúc".
 */
export const PROJECT_CONTRACT_STATUSES: readonly ProjectContractStatus[] = [PROJECT_PREPARING_STATUS, ...CONTRACT_STATUSES, "Tạm dừng", PROJECT_ENDED_STATUS];

/** Mã dịch của Status HĐ dự án (common.finContractStatus.<mã>) — giá trị lạ → null (hiện nguyên chữ). */
export function projectContractStatusCode(status: string | null): string | null {
  if (!status) return null;
  if (status === PROJECT_ENDED_STATUS) return "ENDED";
  if (status === PROJECT_PREPARING_STATUS) return "PREPARING";
  return (CONTRACT_STATUS_CODE as Record<string, string>)[status] ?? null;
}

/**
 * Status HĐ đóng được (OGS-212 spec mục 5; OGS-240 thêm "Đang nghiệm thu" — cùng nhóm "Đang thực hiện"; "Tạm dừng" = chữ cũ, giữ; OGS-368
 * thêm "Chuẩn bị" — PRJ chưa chạy vẫn đóng được).
 */
export const CLOSABLE_CONTRACT_STATUSES: readonly string[] = [PROJECT_PREPARING_STATUS, "Đang thực hiện", "Đang nghiệm thu", "Tạm dừng", "Hoàn thành", "Đã thanh lý"];

export const isProjectEnded = (status: string | null | undefined): boolean => status === PROJECT_ENDED_STATUS;

// ---------- Lỗi ----------

/** Lỗi nghiệp vụ có mã HTTP riêng (API /api/v1 đọc `httpStatus`; server action hiện câu như ActionError thường). */
export class ProjectLifecycleError extends ActionError {
  constructor(
    message: string,
    readonly httpStatus: number,
  ) {
    super(message);
  }
}

export const PROJECT_LIFECYCLE_MSG = {
  notFound: "Không tìm thấy dự án",
  forbidden: "Bạn không có quyền đóng / gia hạn dự án — chỉ CEO và Finance",
  notClient: "Chỉ dự án khách (PRJ có Khách) mới đóng / gia hạn được",
  alreadyEnded: "Dự án đã kết thúc",
  cannotClose: "Dự án đang ở Trạng thái HĐ “{status}” — không đóng được",
  endedNoBudget: "Dự án {project} đã kết thúc — không thêm ngân sách tháng mới",
  quoteOtherBrand: "Báo giá khác Nhãn với PRJ cũ — chọn báo giá cùng Nhãn",
  quoteOtherClient: "Báo giá khác Khách với PRJ cũ — chọn báo giá cùng Khách",
  alreadyRenewed: "PRJ này đã được gia hạn sang PRJ khác — không gia hạn lần 2",
  serviceDuplicate: "Mỗi dịch vụ chỉ chọn 1 lần",
  serviceNotFound: "Dịch vụ không tồn tại — chọn lại",
  serviceRequired: "Chọn dịch vụ cho từng dòng",
  servicesTooMany: "Tối đa 30 dịch vụ",
  picNotFound: "PIC không tồn tại — chọn lại",
  dateInvalid: "Ngày không hợp lệ (YYYY-MM-DD)",
  periodOrder: "Kỳ: ngày kết thúc phải từ ngày bắt đầu trở đi",
  bodyInvalid: "Dữ liệu gửi lên không hợp lệ",
} as const;

export const lifecycleError = (message: string, status: number) => new ProjectLifecycleError(message, status);
export const cannotCloseMessage = (status: string | null): string => PROJECT_LIFECYCLE_MSG.cannotClose.replace("{status}", status ?? "—");
export const endedNoBudgetMessage = (project: string): string => PROJECT_LIFECYCLE_MSG.endedNoBudget.replace("{project}", project);

// ---------- Đóng ----------

export type CloseDecision = { kind: "close" } | { kind: "error"; message: string; status: number };

/** Đóng dự án (spec mục 5, 9): không phải dự án khách → 422; đã kết thúc → 409 "Dự án đã kết thúc" (không đổi gì); Status khác 4 chữ → 422. */
export function closeDecision(project: { issuedFrom: ProjectIssuedFrom; contractStatus: string | null }): CloseDecision {
  if (!project.issuedFrom) return { kind: "error", message: PROJECT_LIFECYCLE_MSG.notClient, status: 422 };
  if (isProjectEnded(project.contractStatus)) return { kind: "error", message: PROJECT_LIFECYCLE_MSG.alreadyEnded, status: 409 };
  if (!project.contractStatus || !CLOSABLE_CONTRACT_STATUSES.includes(project.contractStatus)) {
    return { kind: "error", message: cannotCloseMessage(project.contractStatus), status: 422 };
  }
  return { kind: "close" };
}

// ---------- Gia hạn ----------

export interface RenewPredecessorFacts {
  issuedFrom: ProjectIssuedFrom;
  /** Id PRJ kế nhiệm đã có (null = chưa gia hạn). */
  successorId: string | null;
  /** Khách của PRJ cũ (khách gắn sớm nhất) — null = chưa gắn khách. */
  customerId: string | null;
  /** Nhãn của PRJ cũ (theo phụ lục đã cấp) — null = PRJ cấp từ hợp đồng chưa lưu Nhãn → chỉ kiểm cùng Khách. */
  brandId: string | null;
}

export interface RenewQuoteFacts {
  clientId: string;
  brandId: string;
}

/** Báo giá dùng được để gia hạn PRJ cũ không — chỉ phần cùng Nhãn / Khách (null = được). Báo giá CEO đã duyệt / phiên bản / đã cấp PRJ: project-issue-model.ts. */
export function renewQuoteProblem(predecessor: Pick<RenewPredecessorFacts, "customerId" | "brandId">, quote: RenewQuoteFacts): string | null {
  if (predecessor.brandId && quote.brandId !== predecessor.brandId) return PROJECT_LIFECYCLE_MSG.quoteOtherBrand;
  if (predecessor.customerId && quote.clientId !== predecessor.customerId) return PROJECT_LIFECYCLE_MSG.quoteOtherClient;
  return null;
}

export type RenewDecision = { kind: "renew" } | { kind: "error"; message: string; status: number; field?: ProjectIssueField };

/** Gia hạn (spec mục 9): không phải dự án khách → 422; đã có PRJ kế nhiệm → 409; báo giá khác Nhãn / Khách → 422. */
export function renewDecision(predecessor: RenewPredecessorFacts, quote: RenewQuoteFacts | null): RenewDecision {
  if (!predecessor.issuedFrom) return { kind: "error", message: PROJECT_LIFECYCLE_MSG.notClient, status: 422 };
  if (predecessor.successorId) return { kind: "error", message: PROJECT_LIFECYCLE_MSG.alreadyRenewed, status: 409 };
  if (!quote) return { kind: "renew" };
  const problem = renewQuoteProblem(predecessor, quote);
  return problem ? { kind: "error", message: problem, status: 422, field: "quote_id" } : { kind: "renew" };
}

export const RENEW_SERVICES_MAX = 30;
const ID_RE = /^[a-z0-9]{1,30}$/i;
const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;

export interface RenewServiceInput {
  serviceId: string;
  picUserId: string | null;
}

export interface RenewInput {
  quoteId: string;
  quoteVersion: number;
  /** null = dùng link email đã ghi ở xác nhận báo giá (không có → 422). */
  emailUrl: string | null;
  startDate: Ymd | null;
  endDate: Ymd | null;
  services: RenewServiceInput[];
}

export type Parsed<T> = { value: T } | { error: string; field?: ProjectIssueField | null };

function cleanId(raw: unknown): string | null | undefined {
  if (raw === undefined || raw === null || raw === "") return null;
  if (typeof raw !== "string" || !ID_RE.test(raw.trim())) return undefined;
  return raw.trim();
}

function cleanYmd(raw: unknown): Ymd | null | undefined {
  if (raw === undefined || raw === null || raw === "") return null;
  if (typeof raw !== "string" || !YMD_RE.test(raw)) return undefined;
  const d = new Date(`${raw}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== raw ? undefined : raw;
}

const RENEW_FIELDS = ["quote_id", "quote_version", "email_url", "start_date", "end_date", "services"];

/**
 * POST /projects/<id>/renew { quote_id, quote_version, email_url, start_date?, end_date?, services: [{ service_id, pic_user_id? }] } (snake_case
 * như API khác). Báo giá + link email kiểm như Tạo Project (parseQuoteEvidence).
 */
export function parseRenewBody(body: Record<string, unknown>): Parsed<RenewInput> {
  if (Object.keys(body).some((k) => !RENEW_FIELDS.includes(k))) return { error: PROJECT_LIFECYCLE_MSG.bodyInvalid };
  const evidence = parseQuoteEvidence(body);
  if ("error" in evidence) return evidence;
  const startDate = cleanYmd(body.start_date);
  const endDate = cleanYmd(body.end_date);
  if (startDate === undefined || endDate === undefined) return { error: PROJECT_LIFECYCLE_MSG.dateInvalid };
  if (startDate && endDate && endDate < startDate) return { error: PROJECT_LIFECYCLE_MSG.periodOrder };
  const rawServices = body.services === undefined ? [] : body.services;
  if (!Array.isArray(rawServices)) return { error: PROJECT_LIFECYCLE_MSG.bodyInvalid };
  if (rawServices.length > RENEW_SERVICES_MAX) return { error: PROJECT_LIFECYCLE_MSG.servicesTooMany };
  const services: RenewServiceInput[] = [];
  const seen = new Set<string>();
  for (const row of rawServices) {
    if (!row || typeof row !== "object" || Array.isArray(row)) return { error: PROJECT_LIFECYCLE_MSG.bodyInvalid };
    const r = row as Record<string, unknown>;
    if (Object.keys(r).some((k) => k !== "service_id" && k !== "pic_user_id")) return { error: PROJECT_LIFECYCLE_MSG.bodyInvalid };
    const serviceId = cleanId(r.service_id);
    if (serviceId === undefined) return { error: PROJECT_LIFECYCLE_MSG.serviceNotFound };
    if (serviceId === null) return { error: PROJECT_LIFECYCLE_MSG.serviceRequired };
    if (seen.has(serviceId)) return { error: PROJECT_LIFECYCLE_MSG.serviceDuplicate };
    seen.add(serviceId);
    const picUserId = cleanId(r.pic_user_id);
    if (picUserId === undefined) return { error: PROJECT_LIFECYCLE_MSG.picNotFound };
    services.push({ serviceId, picUserId });
  }
  return { value: { ...evidence.value, startDate, endDate, services } };
}

/** Danh mục dịch vụ chép sang PRJ mới: chỉ Dịch vụ + PIC (không chép Giá trị — spec mục 6). */
export function copiedServices(rows: readonly { serviceId: string; picUserId: string | null }[]): RenewServiceInput[] {
  const seen = new Set<string>();
  return rows.flatMap((r) => {
    if (seen.has(r.serviceId)) return [];
    seen.add(r.serviceId);
    return [{ serviceId: r.serviceId, picUserId: r.picUserId }];
  });
}

// ---------- Số liệu Tổng quan ----------

/** Còn phải thu = Giá trị HĐ − Đã thu (không âm — thu thừa hiện 0). */
export const outstandingOf = (contractValue: number, received: number): number => Math.max(0, contractValue - received);

const dayNumber = (ymd: Ymd): number => Math.floor(Date.parse(`${ymd}T00:00:00Z`) / 86_400_000);

/** Số ngày chạy: từ ngày bắt đầu tới hôm nay (giờ VN), tính cả ngày bắt đầu; chưa tới ngày bắt đầu → 0; không có ngày bắt đầu → null. */
export function daysRunning(startDate: Ymd | null, today: Ymd): number | null {
  if (!startDate) return null;
  const diff = dayNumber(today) - dayNumber(startDate);
  return diff < 0 ? 0 : diff + 1;
}

export interface AcceptanceMilestoneFacts {
  deliveryDate: Ymd | null;
  acceptanceDate: Ymd | null;
  acceptanceDocUrl: string | null;
}

export interface AcceptanceEntry {
  state: "signed" | "pending";
  year: number;
  month: number;
}

/**
 * Biên bản nghiệm thu theo các mốc đang lưu (Epic của dự án — OGS-66): mốc có link BBNT + ngày nghiệm thu → "Đã ký T<tháng nghiệm thu>";
 * mốc có hạn bàn giao mà chưa có BBNT → "Chờ ký T<tháng bàn giao>". Gộp trùng (cùng trạng thái + tháng), xếp theo thời gian.
 */
export function acceptanceSummary(milestones: readonly AcceptanceMilestoneFacts[]): AcceptanceEntry[] {
  const out = new Map<string, AcceptanceEntry>();
  for (const m of milestones) {
    const signed = !!m.acceptanceDocUrl?.trim() && !!m.acceptanceDate;
    const ymd = signed ? m.acceptanceDate : m.deliveryDate;
    if (!ymd) continue;
    const entry: AcceptanceEntry = { state: signed ? "signed" : "pending", year: Number(ymd.slice(0, 4)), month: Number(ymd.slice(5, 7)) };
    out.set(`${entry.year}-${String(entry.month).padStart(2, "0")}-${entry.state}`, entry);
  }
  return [...out.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, e]) => e);
}

// ---------- Tab Dịch vụ ----------

export interface ProjectServiceRow<P> {
  /** Id dòng đã lưu; null = dòng suy ra từ dịch vụ đang gắn của dự án (chưa có dòng nào trong bảng). */
  id: string | null;
  serviceId: string;
  serviceName: string;
  pic: P | null;
  /** Giá trị (VND) — null = chưa nhập. */
  value: number | null;
}

/**
 * Danh mục dịch vụ của dự án: các dòng đã lưu; chưa có dòng nào mà dự án đang gắn dịch vụ (dự án tạo sau khi chạy file SQL thêm sẵn dữ liệu
 * cũ) → 1 dòng theo dịch vụ đó, PIC = PIC dự án, Giá trị trống (cùng luật file SQL).
 */
export function effectiveServiceRows<P>(
  rows: readonly ProjectServiceRow<P>[],
  fallback: { serviceId: string; serviceName: string; pic: P | null } | null,
): ProjectServiceRow<P>[] {
  if (rows.length > 0 || !fallback) return [...rows];
  return [{ id: null, serviceId: fallback.serviceId, serviceName: fallback.serviceName, pic: fallback.pic, value: null }];
}

export interface ServiceTaskFact {
  serviceId: string | null;
  open: boolean;
  overdue: boolean;
}

/** Việc mở / quá hạn theo dịch vụ (chỉ việc của dự án người xem thấy). */
export function serviceTaskCounts(tasks: readonly ServiceTaskFact[]): Map<string, { open: number; overdue: number }> {
  const out = new Map<string, { open: number; overdue: number }>();
  for (const t of tasks) {
    if (!t.serviceId || !t.open) continue;
    const c = out.get(t.serviceId) ?? { open: 0, overdue: 0 };
    c.open += 1;
    if (t.overdue) c.overdue += 1;
    out.set(t.serviceId, c);
  }
  return out;
}

// ---------- Tab Việc ----------

/** Mã việc con = mã việc cha + "." + số thứ tự (vd OGS-201.1). */
export const childTaskCode = (parentCode: string, index: number): string => `${parentCode}.${index + 1}`;

export interface TaskTreeInput<P> {
  id: string;
  code: string;
  title: string;
  status: string;
  serviceName: string | null;
  pic: P | null;
  spaceId: string | null;
  subtasks: { id: string; title: string; status: string; pic: P | null }[];
}

export interface ClientTaskRow<P> {
  id: string;
  /** Việc mở khi bấm dòng (việc con → việc cha). */
  openTaskId: string;
  spaceId: string | null;
  code: string;
  title: string;
  serviceName: string | null;
  pic: P | null;
  status: string;
  child: boolean;
}

/** Bảng Việc: mỗi việc rồi tới các việc con của nó (mã con, dịch vụ theo việc cha, PIC riêng — trống thì theo việc cha). */
export function flattenTaskRows<P>(tasks: readonly TaskTreeInput<P>[]): ClientTaskRow<P>[] {
  return tasks.flatMap((t) => [
    { id: t.id, openTaskId: t.id, spaceId: t.spaceId, code: t.code, title: t.title, serviceName: t.serviceName, pic: t.pic, status: t.status, child: false },
    ...t.subtasks.map((s, i) => ({
      id: s.id,
      openTaskId: t.id,
      spaceId: t.spaceId,
      code: childTaskCode(t.code, i),
      title: s.title,
      serviceName: t.serviceName,
      pic: s.pic ?? t.pic,
      status: s.status,
      child: true,
    })),
  ]);
}

// ---------- Tab Phụ lục & file ----------

export type AnnexFileKind = "approvedQuote" | "customerConfirmation" | "signedAnnex" | "contract";

export interface AnnexFileRow {
  key: string;
  kind: AnnexFileKind;
  /** Tên hiện (số phụ lục, phiên bản báo giá, mã hợp đồng…). */
  name: string;
  url: string;
  /** YYYY-MM-DD theo giờ VN; null = không rõ ngày. */
  date: Ymd | null;
}

export interface AnnexFileSources {
  annex: {
    number: string;
    signedFileUrl: string | null;
    signedDate: Ymd | null;
    quote: { version: number; fileUrl: string; approvedDate: Ymd | null; confirmation: { evidenceUrl: string | null; confirmedDate: Ymd | null } | null } | null;
  } | null;
  contracts: { id: string; code: string; title: string; fileUrl: string | null; date: Ymd | null }[];
}

/** Bảng File · Loại · Ngày: Báo giá đã duyệt · Bằng chứng khách xác nhận · Phụ lục hai bên ký · Hợp đồng (nếu có). Bỏ dòng không có link. */
export function annexFileRows(src: AnnexFileSources): AnnexFileRow[] {
  const rows: AnnexFileRow[] = [];
  const a = src.annex;
  if (a?.quote) {
    if (a.quote.fileUrl) rows.push({ key: "quote", kind: "approvedQuote", name: `v${a.quote.version}`, url: a.quote.fileUrl, date: a.quote.approvedDate });
    const c = a.quote.confirmation;
    if (c?.evidenceUrl) rows.push({ key: "confirmation", kind: "customerConfirmation", name: `v${a.quote.version}`, url: c.evidenceUrl, date: c.confirmedDate });
  }
  if (a?.signedFileUrl) rows.push({ key: "annex", kind: "signedAnnex", name: a.number || "—", url: a.signedFileUrl, date: a.signedDate });
  for (const c of src.contracts) {
    if (c.fileUrl) rows.push({ key: `contract-${c.id}`, kind: "contract", name: `${c.code} · ${c.title}`, url: c.fileUrl, date: c.date });
  }
  return rows;
}
