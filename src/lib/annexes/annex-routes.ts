import "server-only";
import { apiV1Route, readJsonBody } from "@/lib/tasks/api-v1";
import { stepAnnexFor } from "@/lib/annexes/annex-server";
import type { AnnexStepAction } from "@/lib/annexes/annex-model";

/** Route POST /api/v1/annexes/<id>/<bước> (OGS-177): submit / ceo-approve. Thân yêu cầu (nếu có) phải là JSON object. */
export function annexStepRoute(action: AnnexStepAction) {
  return apiV1Route<{ id: string }>(async ({ session, request, params }) => {
    await readJsonBody(request);
    return stepAnnexFor(session, params.id, action);
  });
}
