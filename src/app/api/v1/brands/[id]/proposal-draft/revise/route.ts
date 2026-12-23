import { apiV1Route, readJsonBody } from "@/lib/tasks/api-v1";
import { reviseProposalDraftFor } from "@/lib/crm/proposal-draft-server";

// POST /api/v1/brands/<id>/proposal-draft/revise { note } (OGS-200) — Yêu cầu sửa bản DRAFT: ghi chú bắt buộc (1–2000 ký tự, trống → 400).
// Brief không ở "Đã có DRAFT" → 409; brief mới nhất thiếu ô bắt buộc → 422 `{ error, missing }`. Được → cùng yêu cầu, round + 1, lưu ghi
// chú, brief → "Agent đang soạn". Quyền như /proposal-draft.
export const dynamic = "force-dynamic";

export const POST = apiV1Route<{ id: string }>(async ({ session, request, params }) =>
  reviseProposalDraftFor(session, params.id, await readJsonBody(request)),
);
