import "server-only";
import { apiV1Route, readJsonBody } from "@/lib/tasks/api-v1";
import { stepQuoteFor } from "@/lib/quotes/quote-server";
import type { QuoteStepAction } from "@/lib/quotes/quote-model";

/** Route POST /api/v1/quotes/<id>/<bước> (OGS-176): submit / mgr-approve / ceo-approve / send. Thân yêu cầu (nếu có) phải là JSON object. */
export function quoteStepRoute(action: QuoteStepAction) {
  return apiV1Route<{ id: string }>(async ({ session, request, params }) => {
    await readJsonBody(request);
    return stepQuoteFor(session, params.id, action);
  });
}
