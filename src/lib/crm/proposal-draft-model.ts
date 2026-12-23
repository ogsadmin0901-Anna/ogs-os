import { z } from "zod";
import { BriefError, briefCan, type BriefStatus } from "@/lib/crm/brand-brief-model";
import { quoteActorOf, quoteCan, type QuoteCustomerFacts } from "@/lib/quotes/quote-model";
import type { WorkViewScope } from "@/lib/tasks/work-view-model";

// Brief đề xuất → bản DRAFT báo giá + deck của Proposal Agent AG-07 (OGS-200, W41) — luật THUẦN dùng chung máy chủ
// (proposal-draft-server.ts, kho ghi proposal-draft-store.ts), khối "Bản DRAFT" của tab Brief đề xuất và test (proposal-draft-model.test.ts).
// Chữ hiển thị KHÔNG nằm ở đây (messages components.sales.brandPage.brief.draft). Câu lỗi máy chủ: DRAFT_MSG (bản dịch ở serverErrors).
//  - Trạng thái soạn = brand_brief.status (OGS-199 đã dành AGENT_DANG_SOAN / DA_CO_DRAFT) — bảng yêu cầu KHÔNG có cột trạng thái riêng.
//  - Soạn: đủ 15 ô bắt buộc (missingRequired của OGS-199) + brief chưa ở "Agent đang soạn" → yêu cầu mới (round 1), brief → AGENT_DANG_SOAN.
//  - Yêu cầu sửa: brief ở "Đã có DRAFT" + đủ ô bắt buộc + ghi chú 1–2000 ký tự → cùng yêu cầu, round + 1, brief → AGENT_DANG_SOAN.
//  - DRAFT về (lần này: scripts/seed-proposal-draft-fake.ts) → brief → DA_CO_DRAFT.
//  - Quyền: sửa được brief (briefCan — isCommercialScope) + người rà báo giá cấp Quản lý của khách (quoteCan "mgr-approve" — OGS-176) →
//    CEO / Admin (scope all) và Manager đúng team. Staff, Finance, bot: không.

/** Mã agent ghi ở agent_scores.agent_code. */
export const PROPOSAL_AGENT_CODE = "AG-07";

export const DRAFT_KINDS = ["QUOTATION", "PROPOSAL"] as const;
export type DraftKind = (typeof DRAFT_KINDS)[number];

export const DRAFT_SCORES = ["USED_AS_IS", "EDITED", "WRONG"] as const;
export type DraftScore = (typeof DRAFT_SCORES)[number];

export const REVISION_NOTE_MAX = 2000;

// ---------- Trạng thái ----------

/**
 * Brief được bấm Soạn từ các trạng thái này (đã kiểm đủ ô bắt buộc): Đủ thông tin, Đã có DRAFT (soạn lại = yêu cầu mới). Thêm Đang điền:
 * trạng thái lưu lúc bấm Lưu brief, nên có thể cũ hơn hồ sơ Nhãn (vd bổ sung Ngành A03 ở hồ sơ sau khi lưu) — ô bắt buộc tính lại lúc bấm
 * Soạn mới là nguồn đúng.
 */
export const DRAFT_START_FROM: readonly BriefStatus[] = ["DANG_DIEN", "DU_THONG_TIN", "DA_CO_DRAFT"];
/** Yêu cầu sửa chỉ từ "Đã có DRAFT". */
export const DRAFT_REVISE_FROM: readonly BriefStatus[] = ["DA_CO_DRAFT"];

export const canStartDraft = (status: BriefStatus): boolean => DRAFT_START_FROM.includes(status);
export const canReviseDraft = (status: BriefStatus): boolean => DRAFT_REVISE_FROM.includes(status);

// ---------- Câu lỗi ----------

export const DRAFT_MSG = {
  forbidden: "Bạn không có quyền soạn hoặc xem bản DRAFT của nhãn này — chỉ CEO và Manager phụ trách khách",
  alreadyDrafting: "Agent đang soạn, chờ xong rồi thử lại",
  missingRequired: "Brief còn thiếu ô bắt buộc: {codes}",
  noDraftToRevise: "Chưa có bản DRAFT để yêu cầu sửa — bấm Soạn trước",
  statusChanged: "Brief vừa đổi trạng thái — tải lại trang rồi thử lại",
  noteRequired: "Nhập ghi chú yêu cầu sửa",
  noteTooLong: "Ghi chú yêu cầu sửa tối đa {max} ký tự",
  scoreInvalid: "Điểm chấm không hợp lệ — chọn Dùng nguyên, Có sửa hoặc Sai",
  unknownField: "Trường không hỗ trợ: {field}",
  bodyInvalid: "Dữ liệu gửi lên không hợp lệ",
  fileNotFound: "Không tìm thấy file DRAFT",
  notQuotation: "Chỉ file báo giá mới đưa vào Báo giá được",
  alreadyInQuote: "File này đã tạo phiên bản v{version}",
} as const;

export const draftForbidden = () => new BriefError(DRAFT_MSG.forbidden, 403);
export const draftFileNotFound = () => new BriefError(DRAFT_MSG.fileNotFound, 404);
export const draftConflict = (message: string) => new BriefError(message, 409);
export const alreadyInQuoteMessage = (version: number | null): string => DRAFT_MSG.alreadyInQuote.replace("{version}", version == null ? "?" : String(version));

/** 422 kèm mảng mã ô thiếu (API trả `{ error, missing }`; giao diện đổi mã → nhãn ô trên form). */
export function missingRequiredError(missing: readonly string[]): BriefError {
  return new BriefError(DRAFT_MSG.missingRequired.replace("{codes}", missing.join(", ")), 422, { missing: [...missing] });
}

/** Mảng mã ô thiếu đi kèm lỗi 422 của Soạn / Yêu cầu sửa (null = lỗi khác). */
export function missingOfError(err: unknown): string[] | null {
  if (!(err instanceof BriefError) || err.httpStatus !== 422) return null;
  const missing = err.details?.missing;
  return Array.isArray(missing) && missing.every((m) => typeof m === "string") ? missing : null;
}

/**
 * Lý do KHÔNG cho Soạn (null = được): "Agent đang soạn" → 409; còn ô bắt buộc trống → 422 kèm mã ô. `missing` = missingRequired(…) trên
 * brief đã lưu + hồ sơ Nhãn lúc bấm.
 */
export function startDraftProblem(status: BriefStatus, missing: readonly string[]): BriefError | null {
  if (status === "AGENT_DANG_SOAN") return draftConflict(DRAFT_MSG.alreadyDrafting);
  if (missing.length > 0) return missingRequiredError(missing);
  if (!canStartDraft(status)) return draftConflict(DRAFT_MSG.statusChanged);
  return null;
}

/**
 * Lý do KHÔNG cho Yêu cầu sửa (null = được): "Agent đang soạn" → 409; chưa có DRAFT (brief chưa ở "Đã có DRAFT" hoặc chưa có yêu cầu) → 409;
 * brief mới nhất thiếu ô bắt buộc → 422 kèm mã ô.
 */
export function reviseDraftProblem(status: BriefStatus, missing: readonly string[], hasRequest: boolean): BriefError | null {
  if (status === "AGENT_DANG_SOAN") return draftConflict(DRAFT_MSG.alreadyDrafting);
  if (!canReviseDraft(status) || !hasRequest) return draftConflict(DRAFT_MSG.noDraftToRevise);
  if (missing.length > 0) return missingRequiredError(missing);
  return null;
}

// ---------- Quyền ----------

/**
 * Khối "Bản DRAFT" (xem, Soạn, chấm, Yêu cầu sửa, Đưa vào Báo giá) — CÙNG luật máy chủ dùng (loadBriefBrand của OGS-199 + assertQuoteReviewer
 * của quote-server.ts). Hàm này để test và ghi rõ luật; máy chủ còn kiểm phạm vi khách (canOpenCustomer, quyền space CRM).
 */
export function canUseProposalDraft(input: { userId: string; scope: WorkViewScope | undefined; isBot: boolean; customer: QuoteCustomerFacts }): boolean {
  if (!input.scope || !briefCan(input.scope).edit) return false;
  return quoteCan(quoteActorOf(input.userId, input.scope, input.isBot), input.customer, "mgr-approve");
}

// ---------- Thân yêu cầu ----------

export type DraftParsed<T> = { value: T } | { error: string };

const firstUnknown = (body: Readonly<Record<string, unknown>>, allowed: readonly string[]): string | null =>
  Object.keys(body).find((k) => !allowed.includes(k)) ?? null;

const scoreSchema = z.enum(DRAFT_SCORES);
const noteSchema = z.string().trim().min(1).max(REVISION_NOTE_MAX);

/** PUT /proposal-draft-files/<id>/score — { score: USED_AS_IS | EDITED | WRONG }. */
export function parseScoreBody(body: Readonly<Record<string, unknown>>): DraftParsed<{ score: DraftScore }> {
  const extra = firstUnknown(body, ["score"]);
  if (extra) return { error: DRAFT_MSG.unknownField.replace("{field}", extra) };
  const r = scoreSchema.safeParse(body.score);
  return r.success ? { value: { score: r.data } } : { error: DRAFT_MSG.scoreInvalid };
}

/** POST /brands/<id>/proposal-draft/revise — { note } bắt buộc, bỏ khoảng trắng đầu cuối, 1–2000 ký tự. */
export function parseReviseBody(body: Readonly<Record<string, unknown>>): DraftParsed<{ note: string }> {
  const extra = firstUnknown(body, ["note"]);
  if (extra) return { error: DRAFT_MSG.unknownField.replace("{field}", extra) };
  if (body.note !== undefined && body.note !== null && typeof body.note !== "string") return { error: DRAFT_MSG.bodyInvalid };
  const r = noteSchema.safeParse(body.note ?? "");
  if (r.success) return { value: { note: r.data } };
  const tooLong = typeof body.note === "string" && body.note.trim().length > REVISION_NOTE_MAX;
  return { error: tooLong ? DRAFT_MSG.noteTooLong.replace("{max}", String(REVISION_NOTE_MAX)) : DRAFT_MSG.noteRequired };
}

/** Thân không nhận trường nào (POST Soạn, POST Đưa vào Báo giá). */
export function parseEmptyBody(body: Readonly<Record<string, unknown>>): DraftParsed<null> {
  const extra = firstUnknown(body, []);
  return extra ? { error: DRAFT_MSG.unknownField.replace("{field}", extra) } : { value: null };
}

// ---------- Hiển thị ----------

/** File của round đang hiện (round mới nhất của yêu cầu mới nhất): Báo giá trước Deck, rồi theo thời điểm tạo. */
export function filesOfRound<T extends { round: number; kind: DraftKind; createdAt: Date }>(files: readonly T[], round: number): T[] {
  const order: Record<DraftKind, number> = { QUOTATION: 0, PROPOSAL: 1 };
  return files.filter((f) => f.round === round).sort((a, b) => order[a.kind] - order[b.kind] || a.createdAt.getTime() - b.createdAt.getTime());
}

/** Số phiên bản báo giá sẽ tạo khi Đưa vào Báo giá: chưa có báo giá → v1, còn không → bản mới nhất + 1. */
export const nextQuoteVersion = (latestVersion: number | null | undefined): number => (latestVersion ? latestVersion + 1 : 1);

/** Dòng kiểm giá có nội dung (trống / toàn khoảng trắng → null — giao diện cảnh báo "Chưa có dòng kiểm giá"). */
export const priceCheckOf = (note: string | null | undefined): string | null => (note && note.trim() ? note.trim() : null);
