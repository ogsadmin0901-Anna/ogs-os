import { apiV1Route, readJsonBody } from "@/lib/tasks/api-v1";
import { scoreProposalDraftFileFor } from "@/lib/crm/proposal-draft-server";

// PUT /api/v1/proposal-draft-files/<id>/score { score: USED_AS_IS | EDITED | WRONG } (OGS-200) — chấm 1 file DRAFT vào Agent Scorecard
// (agent_scores, agent AG-07). Mỗi file 1 điểm: chấm lại ghi đè điểm + người chấm. File không có → 404. Quyền như /proposal-draft của Nhãn.
// Trả lại khối DRAFT của Nhãn.
export const dynamic = "force-dynamic";

export const PUT = apiV1Route<{ id: string }>(async ({ session, request, params }) =>
  scoreProposalDraftFileFor(session, params.id, await readJsonBody(request)),
);
