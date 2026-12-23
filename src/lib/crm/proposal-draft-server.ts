import "server-only";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { isId } from "@/lib/ids";
import { R2_PUBLIC_URL } from "@/lib/r2";
import type { AuthSession } from "@/lib/require-auth";
import { BRIEF_MSG, BriefError, EMPTY_BRIEF, isBriefStatus, missingRequired, readStoredBrief, type BriefStatus } from "@/lib/crm/brand-brief-model";
import { loadBriefBrand, type BriefBrand } from "@/lib/crm/brand-brief-server";
import { brandPageHref } from "@/lib/crm/brand-page-model";
import {
  filesOfRound,
  nextQuoteVersion,
  parseEmptyBody,
  parseReviseBody,
  parseScoreBody,
  priceCheckOf,
  reviseDraftProblem,
  startDraftProblem,
  alreadyInQuoteMessage,
  draftConflict,
  draftFileNotFound,
  draftForbidden,
  DRAFT_MSG,
  type DraftKind,
  type DraftParsed,
  type DraftScore,
} from "@/lib/crm/proposal-draft-model";
import { draftFileToQuote, latestDraftRequest, reviseDraft, scoreDraftFile, startDraft } from "@/lib/crm/proposal-draft-store";
import { QUOTE_MSG, cleanQuoteFileUrl, quoteDto, quoteUnprocessable, type QuoteDto } from "@/lib/quotes/quote-model";
import { assertQuoteReviewer, refreshCustomerQuotes } from "@/lib/quotes/quote-server";

// OGS-200 — lớp máy chủ của khối "Bản DRAFT" (tab Brief đề xuất của trang Nhãn): dùng chung API /api/v1/brands/<id>/proposal-draft(*),
// /api/v1/proposal-draft-files/<id>/* và server action src/actions/proposal-draft.ts. Server-only, KHÔNG "use server". Mã HTTP qua BriefError.
// Quyền mọi hành động (xem, Soạn, chấm, Yêu cầu sửa, Đưa vào Báo giá) — chặn ở đây, giao diện chỉ ẩn:
//  1. người rà báo giá cấp Quản lý của khách (assertQuoteReviewer — quote-server.ts, = assertCan(…, "mgr-approve")) → không thì 403
//     (Staff, Finance, bot, Manager khác team);
//  2. loadBriefBrand của OGS-199 (sửa được brief + mở được khách + quyền space CRM) → 403 / 404 như brief.
// Ô bắt buộc: missingRequired của OGS-199 trên brief ĐÃ LƯU + hồ sơ Nhãn lúc bấm.

// ---------- Dữ liệu trả về (snake_case) ----------

export interface ProposalDraftFileView {
  id: string;
  kind: DraftKind;
  title: string;
  url: string;
  /** Dòng kiểm giá agent ghi (chỉ file Báo giá); null = chưa có. */
  price_check_note: string | null;
  score: { value: DraftScore; scored_by: string | null; scored_at: string } | null;
  /** Phiên bản báo giá đã tạo từ file này (Đưa vào Báo giá); null = chưa. */
  quote: { id: string; version: number } | null;
}

export interface ProposalDraftView {
  brand: { id: string; name: string; client_id: string; archived: boolean };
  /** Trạng thái brief (nguồn duy nhất của trạng thái soạn). */
  status: BriefStatus;
  /** Yêu cầu soạn mới nhất; null = chưa bấm Soạn lần nào. */
  request: { id: string; round: number; revision_note: string | null; created_at: string; created_by: string | null } | null;
  /** File của round mới nhất của yêu cầu mới nhất (Báo giá trước Deck). */
  files: ProposalDraftFileView[];
  /** Số phiên bản báo giá sẽ tạo khi Đưa vào Báo giá (chưa có báo giá → 1). */
  next_quote_version: number;
  /** Tab Báo giá & xác nhận của trang Nhãn. */
  quotes_href: string;
}

const badRequest = (message: string) => new BriefError(message, 400);

function value<T>(parsed: DraftParsed<T>): T {
  if ("error" in parsed) throw badRequest(parsed.error);
  return parsed.value;
}

// ---------- Quyền ----------

/** Kiểm quyền khối DRAFT (đầu file) + nạp Nhãn. */
async function loadDraftBrand(session: AuthSession, brandId: unknown): Promise<BriefBrand> {
  const row = isId(brandId)
    ? await db.customerBrand.findUnique({
        where: { id: brandId },
        select: { customer: { select: { id: true, name: true, spaceId: true, ownerId: true, teamId: true } } },
      })
    : null;
  if (!row) throw new BriefError(BRIEF_MSG.brandNotFound, 404);
  await assertQuoteReviewer(session, row.customer, draftForbidden);
  return (await loadBriefBrand(session, brandId)).brand;
}

/** File DRAFT + Nhãn của nó (qua yêu cầu → brief). `expectBrandId` (server action) khác Nhãn của file → 404. */
async function loadDraftFile(session: AuthSession, fileId: unknown, expectBrandId?: string) {
  const file = isId(fileId)
    ? await db.proposalDraftFile.findUnique({
        where: { id: fileId },
        select: { id: true, kind: true, url: true, quoteId: true, quote: { select: { version: true } }, request: { select: { brief: { select: { brandId: true } } } } },
      })
    : null;
  if (!file || (expectBrandId !== undefined && file.request.brief.brandId !== expectBrandId)) throw draftFileNotFound();
  const brand = await loadDraftBrand(session, file.request.brief.brandId);
  return { file, brand };
}

// ---------- Đọc ----------

async function briefOf(brandId: string) {
  return db.brandBrief.findUnique({ where: { brandId }, select: { id: true, status: true, fields: true, updatedAt: true } });
}

/** Ô bắt buộc còn trống trên brief đã lưu + hồ sơ Nhãn (cùng cách GET brief tính — brand-brief-server.ts viewOf). */
function missingOf(brand: BriefBrand, fields: unknown): string[] {
  const stored = fields === undefined ? EMPTY_BRIEF : readStoredBrief({ fields, channels: [], competitors: [], theme: {}, services: [] });
  return missingRequired(stored.fields, { name: brand.name, industry: brand.industry });
}

async function viewOf(brand: BriefBrand): Promise<ProposalDraftView> {
  const [brief, latestQuote] = await Promise.all([
    db.brandBrief.findUnique({ where: { brandId: brand.id }, select: { id: true, status: true } }),
    db.quote.findFirst({ where: { brandId: brand.id }, orderBy: { version: "desc" }, select: { version: true } }),
  ]);
  const request = brief
    ? await db.proposalDraftRequest.findFirst({
        where: { briefId: brief.id },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        select: { id: true, round: true, revisionNote: true, createdAt: true, createdBy: { select: { name: true } } },
      })
    : null;
  const files = request
    ? await db.proposalDraftFile.findMany({
        where: { requestId: request.id, round: request.round },
        select: {
          id: true,
          round: true,
          kind: true,
          title: true,
          url: true,
          priceCheckNote: true,
          createdAt: true,
          quote: { select: { id: true, version: true } },
          score: { select: { score: true, scoredAt: true, scoredBy: { select: { name: true } } } },
        },
      })
    : [];
  return {
    brand: { id: brand.id, name: brand.name, client_id: brand.customerId, archived: brand.archived },
    status: brief && isBriefStatus(brief.status) ? brief.status : "DANG_DIEN",
    request: request
      ? { id: request.id, round: request.round, revision_note: request.revisionNote, created_at: request.createdAt.toISOString(), created_by: request.createdBy?.name ?? null }
      : null,
    files: request
      ? filesOfRound(files, request.round).map((f) => ({
          id: f.id,
          kind: f.kind,
          title: f.title,
          url: f.url,
          price_check_note: f.kind === "QUOTATION" ? priceCheckOf(f.priceCheckNote) : null,
          score: f.score ? { value: f.score.score, scored_by: f.score.scoredBy?.name ?? null, scored_at: f.score.scoredAt.toISOString() } : null,
          quote: f.quote ? { id: f.quote.id, version: f.quote.version } : null,
        }))
      : [],
    next_quote_version: nextQuoteVersion(latestQuote?.version),
    quotes_href: brandPageHref(brand.customer.spaceId, brand.customerId, brand.id, "quotes"),
  };
}

function refreshBrand(brand: BriefBrand): void {
  revalidatePath(brandPageHref(brand.customer.spaceId, brand.customerId, brand.id).split("?")[0]);
}

/** GET /brands/<id>/proposal-draft — yêu cầu mới nhất, round, file của round mới nhất kèm điểm và phiên bản báo giá đã tạo. */
export async function proposalDraftFor(session: AuthSession, brandId: unknown): Promise<ProposalDraftView> {
  return viewOf(await loadDraftBrand(session, brandId));
}

// ---------- Ghi ----------

/**
 * POST /brands/<id>/proposal-draft — Soạn: brief đang "Agent đang soạn" → 409; thiếu ô bắt buộc → 422 kèm `missing` (mã ô); đủ → yêu cầu
 * mới round 1, brief → "Agent đang soạn". Hai người cùng bấm → 1 lượt qua, lượt sau 409.
 */
export async function startProposalDraftFor(session: AuthSession, brandId: unknown, body: Readonly<Record<string, unknown>> = {}): Promise<ProposalDraftView> {
  value(parseEmptyBody(body));
  const brand = await loadDraftBrand(session, brandId);
  const brief = await briefOf(brand.id);
  const status: BriefStatus = brief && isBriefStatus(brief.status) ? brief.status : "DANG_DIEN";
  const problem = startDraftProblem(status, missingOf(brand, brief?.fields));
  if (problem) throw problem;
  if (!brief) throw draftConflict(DRAFT_MSG.statusChanged); // không tới được: chưa có brief thì còn thiếu ô bắt buộc (422 ở trên)
  await startDraft(db, { briefId: brief.id, briefUpdatedAt: brief.updatedAt, userId: session.user.id });
  refreshBrand(brand);
  return viewOf(brand);
}

/**
 * POST /brands/<id>/proposal-draft/revise — { note }: ghi chú trống / quá 2000 ký tự → 400; brief không ở "Đã có DRAFT" → 409; brief mới
 * nhất thiếu ô bắt buộc → 422 kèm `missing`; được → cùng yêu cầu, round + 1, lưu ghi chú, brief → "Agent đang soạn".
 */
export async function reviseProposalDraftFor(session: AuthSession, brandId: unknown, body: Readonly<Record<string, unknown>>): Promise<ProposalDraftView> {
  const { note } = value(parseReviseBody(body));
  const brand = await loadDraftBrand(session, brandId);
  const brief = await briefOf(brand.id);
  const status: BriefStatus = brief && isBriefStatus(brief.status) ? brief.status : "DANG_DIEN";
  const request = brief ? await latestDraftRequest(db, brief.id) : null;
  const problem = reviseDraftProblem(status, missingOf(brand, brief?.fields), !!request);
  if (problem) throw problem;
  if (!brief) throw draftConflict(DRAFT_MSG.noDraftToRevise);
  await reviseDraft(db, { briefId: brief.id, briefUpdatedAt: brief.updatedAt, note });
  refreshBrand(brand);
  return viewOf(brand);
}

/** PUT /proposal-draft-files/<id>/score — { score }: mỗi file 1 điểm, chấm lại ghi đè. File không có → 404. */
export async function scoreProposalDraftFileFor(
  session: AuthSession,
  fileId: unknown,
  body: Readonly<Record<string, unknown>>,
  expectBrandId?: string,
): Promise<ProposalDraftView> {
  const { score } = value(parseScoreBody(body));
  const { file, brand } = await loadDraftFile(session, fileId, expectBrandId);
  await scoreDraftFile(db, { fileId: file.id, score, userId: session.user.id });
  return viewOf(brand);
}

export interface DraftToQuoteResult {
  quote: QuoteDto;
  draft: ProposalDraftView;
}

/**
 * POST /proposal-draft-files/<id>/to-quote — Đưa file báo giá vào Báo giá (W36): phiên bản mới ở Nháp với link Google Sheet của file
 * (nhãn chưa có báo giá → v1). Deck → 422; nhãn đã ẩn → 422 (luật Báo giá); file đã tạo phiên bản → 409; bản mới nhất Khách xác nhận → 409.
 */
export async function proposalDraftFileToQuoteFor(session: AuthSession, fileId: unknown, body: Readonly<Record<string, unknown>> = {}, expectBrandId?: string): Promise<DraftToQuoteResult> {
  value(parseEmptyBody(body));
  const { file, brand } = await loadDraftFile(session, fileId, expectBrandId);
  if (file.kind !== "QUOTATION") throw new BriefError(DRAFT_MSG.notQuotation, 422);
  if (file.quoteId) throw draftConflict(alreadyInQuoteMessage(file.quote?.version ?? null));
  if (brand.archived) throw quoteUnprocessable(QUOTE_MSG.brandArchived);
  const url = cleanQuoteFileUrl(file.url, { r2Base: R2_PUBLIC_URL ?? "", brandId: brand.id });
  if ("error" in url) throw quoteUnprocessable(url.error);
  const created = await draftFileToQuote(db, {
    fileId: file.id,
    brand: { id: brand.id, customerId: brand.customerId, name: brand.name },
    fileUrl: url.value,
    userId: session.user.id,
  });
  refreshCustomerQuotes(brand.customer);
  refreshBrand(brand);
  return { quote: quoteDto(created), draft: await viewOf(brand) };
}
