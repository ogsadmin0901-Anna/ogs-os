"use server";

import { requireAuth } from "@/lib/require-auth";
import { missingOfError } from "@/lib/crm/proposal-draft-model";
import {
  proposalDraftFileToQuoteFor,
  proposalDraftFor,
  reviseProposalDraftFor,
  scoreProposalDraftFileFor,
  startProposalDraftFor,
  type DraftToQuoteResult,
  type ProposalDraftView,
} from "@/lib/crm/proposal-draft-server";

// Khối "Bản DRAFT" của tab Brief đề xuất (OGS-200): cùng lớp máy chủ với API /api/v1/brands/<id>/proposal-draft(*) và
// /api/v1/proposal-draft-files/<id>/* (proposal-draft-server.ts) — quyền kiểm ở đó (giao diện chỉ ẩn). Thân yêu cầu dùng đúng dạng
// snake_case của API. File phải thuộc đúng Nhãn đang mở (khác → 404).

export type { DraftToQuoteResult, ProposalDraftFileView, ProposalDraftView } from "@/lib/crm/proposal-draft-server";

/** Kết quả Soạn / Yêu cầu sửa: còn thiếu ô bắt buộc → mã ô (giao diện đổi sang nhãn ô trên form), không ném lỗi. */
export type DraftWriteResult = { ok: true; draft: ProposalDraftView } | { ok: false; missing: string[] };

async function orMissing(run: () => Promise<ProposalDraftView>): Promise<DraftWriteResult> {
  try {
    return { ok: true, draft: await run() };
  } catch (err) {
    const missing = missingOfError(err);
    if (missing) return { ok: false, missing };
    throw err;
  }
}

export async function getProposalDraft(brandId: string): Promise<ProposalDraftView> {
  return proposalDraftFor(await requireAuth(), brandId);
}

export async function startProposalDraft(brandId: string): Promise<DraftWriteResult> {
  const session = await requireAuth();
  return orMissing(() => startProposalDraftFor(session, brandId));
}

export async function reviseProposalDraft(brandId: string, note: string): Promise<DraftWriteResult> {
  const session = await requireAuth();
  return orMissing(() => reviseProposalDraftFor(session, brandId, { note }));
}

export async function scoreProposalDraftFile(brandId: string, fileId: string, score: string): Promise<ProposalDraftView> {
  return scoreProposalDraftFileFor(await requireAuth(), fileId, { score }, brandId);
}

export async function proposalDraftFileToQuote(brandId: string, fileId: string): Promise<DraftToQuoteResult> {
  return proposalDraftFileToQuoteFor(await requireAuth(), fileId, {}, brandId);
}
