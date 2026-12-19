"use server";

import { requireAuth } from "@/lib/require-auth";
import {
  confirmQuoteFor,
  createQuoteFor,
  customerQuotesFor,
  newVersionFor,
  stepQuoteFor,
  updateQuoteFileFor,
  type CustomerQuotesView,
} from "@/lib/quotes/quote-server";
import { isQuoteStepAction, quoteForbidden, type QuoteStepAction } from "@/lib/quotes/quote-model";

// Khối "Báo giá" ở hồ sơ khách (OGS-176): cùng lớp máy chủ với API /api/v1/brands/<id>/quotes và /api/v1/quotes/<id>/* (quote-server.ts) —
// quyền kiểm ở đó (giao diện chỉ ẩn nút). Thân yêu cầu dùng đúng tên trường snake_case của API.

export type { CustomerQuotesView } from "@/lib/quotes/quote-server";

export async function getCustomerQuotes(customerId: string): Promise<CustomerQuotesView> {
  return customerQuotesFor(await requireAuth(), customerId);
}

export async function createCustomerQuote(brandId: string, fileUrl: string): Promise<void> {
  await createQuoteFor(await requireAuth(), brandId, { file_url: fileUrl });
}

export async function createQuoteVersion(quoteId: string, fileUrl: string | null): Promise<void> {
  await newVersionFor(await requireAuth(), quoteId, fileUrl ? { file_url: fileUrl } : {});
}

export async function changeQuoteFile(quoteId: string, fileUrl: string): Promise<void> {
  await updateQuoteFileFor(await requireAuth(), quoteId, { file_url: fileUrl });
}

export async function stepCustomerQuote(quoteId: string, action: QuoteStepAction): Promise<void> {
  if (!isQuoteStepAction(action)) throw quoteForbidden();
  await stepQuoteFor(await requireAuth(), quoteId, action);
}

export interface ConfirmQuoteInput {
  confirmedVersion: number;
  /** "YYYY-MM-DD" */
  confirmedAt: string;
  confirmerName: string;
  evidenceUrl: string;
}

export interface ConfirmQuoteView {
  created: boolean;
  appendixTaskCode: string | null;
  customerActive: boolean;
  warning: string | null;
}

export async function confirmCustomerQuote(quoteId: string, input: ConfirmQuoteInput): Promise<ConfirmQuoteView> {
  const r = await confirmQuoteFor(await requireAuth(), quoteId, {
    confirmed_version: input?.confirmedVersion,
    confirmed_at: input?.confirmedAt,
    confirmer_name: input?.confirmerName,
    evidence_url: input?.evidenceUrl,
  });
  return { created: r.created, appendixTaskCode: r.appendixTask?.code ?? null, customerActive: r.customerActive, warning: r.warning };
}
