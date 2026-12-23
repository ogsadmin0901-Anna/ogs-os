import { Prisma, type PrismaClient } from "@prisma/client";
import { QUOTE_MSG, QuoteError, quoteConflict, type QuoteRowSource } from "@/lib/quotes/quote-model";
import { createFirstQuoteTx, createNextVersionTx, isUniqueViolation } from "@/lib/quotes/quote-store";
import {
  DRAFT_MSG,
  DRAFT_REVISE_FROM,
  DRAFT_START_FROM,
  PROPOSAL_AGENT_CODE,
  alreadyInQuoteMessage,
  draftConflict,
  draftFileNotFound,
  type DraftKind,
  type DraftScore,
} from "@/lib/crm/proposal-draft-model";

// OGS-200 — kho ghi bản DRAFT của Proposal Agent: mọi lần ghi proposal_draft_requests / proposal_draft_files / agent_scores và đổi
// brand_brief.status do soạn DRAFT đi qua đây. Nhận PrismaClient từ nơi gọi (máy chủ: db chung; script giả / test DB: client riêng) →
// KHÔNG "server-only", không import @/lib/db. Quyền + kiểm ô bắt buộc ở nơi gọi (proposal-draft-server.ts). Luật thuần: proposal-draft-model.ts.
//
// Chống ghi đè khi gọi song song: đổi trạng thái brief là UPDATE … WHERE status IN (…) AND updated_at = <lúc đọc> (0 dòng → 409; brief vừa
// được lưu sau lúc kiểm ô bắt buộc cũng 409). Giữ nguyên updated_at của brief (là "Lưu lần cuối" của form, không phải lúc bấm Soạn).
// Đưa vào Báo giá: tạo phiên bản + ghi quote_id có điều kiện quote_id IS NULL trong CÙNG giao dịch; khoá duy nhất quote_id là lớp chặn cuối.

type Tx = Prisma.TransactionClient;
export type DraftDb = PrismaClient;

/** Yêu cầu soạn mới nhất của brief (created_at mới nhất). */
export async function latestDraftRequest(db: DraftDb | Tx, briefId: string): Promise<{ id: string; round: number } | null> {
  return db.proposalDraftRequest.findFirst({ where: { briefId }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { id: true, round: true } });
}

async function statusConflict(tx: Tx, briefId: string): Promise<never> {
  const now = await tx.brandBrief.findUnique({ where: { id: briefId }, select: { status: true } });
  throw draftConflict(now?.status === "AGENT_DANG_SOAN" ? DRAFT_MSG.alreadyDrafting : DRAFT_MSG.statusChanged);
}

/**
 * Soạn: brief (đúng bản đã kiểm ô bắt buộc — `briefUpdatedAt`) từ DRAFT_START_FROM → AGENT_DANG_SOAN + yêu cầu mới round 1. Hai người cùng
 * bấm → chỉ 1 lượt qua, lượt sau 409.
 */
export async function startDraft(db: DraftDb, input: { briefId: string; briefUpdatedAt: Date; userId: string }): Promise<{ id: string; round: number }> {
  return db.$transaction(async (tx) => {
    const moved = await tx.brandBrief.updateMany({
      where: { id: input.briefId, status: { in: [...DRAFT_START_FROM] }, updatedAt: input.briefUpdatedAt },
      data: { status: "AGENT_DANG_SOAN", updatedAt: input.briefUpdatedAt },
    });
    if (moved.count !== 1) await statusConflict(tx, input.briefId);
    return tx.proposalDraftRequest.create({ data: { briefId: input.briefId, round: 1, createdById: input.userId }, select: { id: true, round: true } });
  });
}

/**
 * Yêu cầu sửa: brief "Đã có DRAFT" (đúng bản đã kiểm ô bắt buộc) → AGENT_DANG_SOAN; yêu cầu mới nhất round + 1, revision_note = ghi chú.
 * Chưa có yêu cầu → 409.
 */
export async function reviseDraft(db: DraftDb, input: { briefId: string; briefUpdatedAt: Date; note: string }): Promise<{ id: string; round: number }> {
  return db.$transaction(async (tx) => {
    const request = await latestDraftRequest(tx, input.briefId);
    if (!request) throw draftConflict(DRAFT_MSG.noDraftToRevise);
    const moved = await tx.brandBrief.updateMany({
      where: { id: input.briefId, status: { in: [...DRAFT_REVISE_FROM] }, updatedAt: input.briefUpdatedAt },
      data: { status: "AGENT_DANG_SOAN", updatedAt: input.briefUpdatedAt },
    });
    if (moved.count !== 1) await statusConflict(tx, input.briefId);
    return tx.proposalDraftRequest.update({
      where: { id: request.id },
      data: { round: { increment: 1 }, revisionNote: input.note },
      select: { id: true, round: true },
    });
  });
}

export interface DraftFileInput {
  kind: DraftKind;
  title: string;
  url: string;
  priceCheckNote?: string | null;
}

/**
 * DRAFT về: thêm file cho round hiện tại của yêu cầu mới nhất, brief AGENT_DANG_SOAN → DA_CO_DRAFT (1 giao dịch). Brief không ở "Agent đang
 * soạn" / chưa có yêu cầu → 409. Lần này chỉ script dữ liệu giả gọi (scripts/seed-proposal-draft-fake.ts); API cho AG-07 làm ở việc sau.
 */
export async function deliverDraftFiles(db: DraftDb, input: { briefId: string; files: readonly DraftFileInput[] }): Promise<{ requestId: string; round: number; fileIds: string[] }> {
  return db.$transaction(async (tx) => {
    const brief = await tx.brandBrief.findUnique({ where: { id: input.briefId }, select: { status: true, updatedAt: true } });
    if (!brief || brief.status !== "AGENT_DANG_SOAN") throw draftConflict(DRAFT_MSG.statusChanged);
    const request = await latestDraftRequest(tx, input.briefId);
    if (!request) throw draftConflict(DRAFT_MSG.statusChanged);
    const moved = await tx.brandBrief.updateMany({
      where: { id: input.briefId, status: "AGENT_DANG_SOAN" },
      data: { status: "DA_CO_DRAFT", updatedAt: brief.updatedAt },
    });
    if (moved.count !== 1) throw draftConflict(DRAFT_MSG.statusChanged);
    const fileIds: string[] = [];
    for (const f of input.files) {
      const row = await tx.proposalDraftFile.create({
        data: { requestId: request.id, round: request.round, kind: f.kind, title: f.title, url: f.url, priceCheckNote: f.priceCheckNote ?? null },
        select: { id: true },
      });
      fileIds.push(row.id);
    }
    return { requestId: request.id, round: request.round, fileIds };
  });
}

/** Chấm 1 file: mỗi file 1 điểm — chấm lại thì ghi đè điểm + người chấm + thời điểm (upsert theo draft_file_id). */
export async function scoreDraftFile(
  db: DraftDb,
  input: { fileId: string; score: DraftScore; userId: string; now?: Date },
): Promise<{ score: DraftScore; scoredById: string; scoredAt: Date }> {
  const scoredAt = input.now ?? new Date();
  const write = () =>
    db.agentScore.upsert({
      where: { draftFileId: input.fileId },
      create: { agentCode: PROPOSAL_AGENT_CODE, draftFileId: input.fileId, score: input.score, scoredById: input.userId, scoredAt },
      update: { score: input.score, scoredById: input.userId, scoredAt },
      select: { score: true, scoredById: true, scoredAt: true },
    });
  try {
    return await write();
  } catch (err) {
    // Hai người chấm lần đầu cùng lúc: lượt sau đụng khoá duy nhất draft_file_id → ghi đè như chấm lại.
    if (isUniqueViolation(err)) return write();
    throw err;
  }
}

async function linkedVersion(db: DraftDb | Tx, fileId: string): Promise<number | null | undefined> {
  const row = await db.proposalDraftFile.findUnique({ where: { id: fileId }, select: { quoteId: true, quote: { select: { version: true } } } });
  if (!row) throw draftFileNotFound();
  return row.quoteId ? (row.quote?.version ?? null) : undefined;
}

/**
 * Đưa file DRAFT báo giá vào Báo giá — 1 giao dịch: file chưa có quote_id (đã có → 409 "File này đã tạo phiên bản vN") → nhãn chưa có báo
 * giá thì tạo v1 (createFirstQuoteTx), còn không thì phiên bản mới từ bản mới nhất (createNextVersionTx — bản cũ → Đã thay thế, giữ link
 * + ngày; bản Khách xác nhận → 409) → ghi quote_id WHERE quote_id IS NULL (0 dòng → 409, giao dịch huỷ). Quyền, loại file, nhãn ẩn, link:
 * nơi gọi kiểm.
 */
export async function draftFileToQuote(
  db: DraftDb,
  input: { fileId: string; brand: { id: string; customerId: string; name: string }; fileUrl: string; userId: string },
): Promise<QuoteRowSource> {
  try {
    return await db.$transaction(async (tx) => {
      const done = await linkedVersion(tx, input.fileId);
      if (done !== undefined) throw draftConflict(alreadyInQuoteMessage(done));
      const latest = await tx.quote.findFirst({ where: { brandId: input.brand.id }, orderBy: { version: "desc" }, select: { id: true } });
      const quote = latest
        ? await createNextVersionTx(tx, { quoteId: latest.id, fileUrl: input.fileUrl, userId: input.userId })
        : await createFirstQuoteTx(tx, { brand: input.brand, fileUrl: input.fileUrl, userId: input.userId });
      const linked = await tx.proposalDraftFile.updateMany({ where: { id: input.fileId, quoteId: null }, data: { quoteId: quote.id } });
      if (linked.count !== 1) throw draftConflict(alreadyInQuoteMessage(null));
      return quote;
    });
  } catch (err) {
    // Gọi song song: lượt sau đụng bước chuyển bản cũ (409 báo giá) / khoá duy nhất (brand_id, version) hoặc quote_id / quote_id đã có →
    // đọc lại file: lượt đầu đã ghi quote_id → báo đúng "File này đã tạo phiên bản vN".
    const conflict = isUniqueViolation(err) || (err instanceof QuoteError && err.httpStatus === 409) || (err instanceof Error && err.message.startsWith(DRAFT_MSG.alreadyInQuote.split("{")[0]));
    if (conflict) {
      const done = await linkedVersion(db, input.fileId);
      if (done !== undefined) throw draftConflict(alreadyInQuoteMessage(done));
      if (isUniqueViolation(err)) throw quoteConflict(QUOTE_MSG.versionTaken);
    }
    throw err;
  }
}
