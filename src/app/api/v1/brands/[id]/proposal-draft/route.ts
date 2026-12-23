import { apiResult, apiV1Route, readJsonBody } from "@/lib/tasks/api-v1";
import { proposalDraftFor, startProposalDraftFor } from "@/lib/crm/proposal-draft-server";

// /api/v1/brands/<id>/proposal-draft (OGS-200) — khối "Bản DRAFT" của tab Brief đề xuất (W41): báo giá + deck do Proposal Agent AG-07 soạn.
//   GET: trạng thái brief, yêu cầu soạn mới nhất (round, ghi chú sửa gần nhất), file của round mới nhất kèm điểm chấm, phiên bản báo giá đã
//        tạo, số phiên bản báo giá kế tiếp.
//   POST {}: Soạn (201) — brief đang "Agent đang soạn" → 409; thiếu ô bắt buộc → 422 `{ error, missing: [mã ô…] }`; đủ → yêu cầu mới
//        round 1, brief → "Agent đang soạn".
// Quyền: CEO / Admin, Manager phụ trách khách (người rà báo giá — quoteCan "mgr-approve") + qua luật brief (loadBriefBrand). Staff,
// Finance, bot, Manager khác team → 403. Luật: src/lib/crm/proposal-draft-model.ts · máy chủ: proposal-draft-server.ts.
export const dynamic = "force-dynamic";

export const GET = apiV1Route<{ id: string }>(async ({ session, params }) => proposalDraftFor(session, params.id));

export const POST = apiV1Route<{ id: string }>(async ({ session, request, params }) =>
  apiResult(201, await startProposalDraftFor(session, params.id, await readJsonBody(request))),
);
