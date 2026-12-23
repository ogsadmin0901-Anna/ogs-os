import { apiResult, apiV1Route, readJsonBody } from "@/lib/tasks/api-v1";
import { proposalDraftFileToQuoteFor } from "@/lib/crm/proposal-draft-server";

// POST /api/v1/proposal-draft-files/<id>/to-quote (OGS-200) — Đưa file DRAFT báo giá vào Báo giá (W36): phiên bản mới ở Nháp với link
// Google Sheet của file (201 `{ quote, draft }`). Nhãn chưa có báo giá → v1; có → bản mới nhất + 1, bản cũ → Đã thay thế (giữ link, ngày).
// File đã tạo phiên bản → 409 "File này đã tạo phiên bản vN"; bản mới nhất Khách xác nhận → 409; file Deck / Nhãn đã ẩn → 422; file không
// có → 404. Quyền như /proposal-draft của Nhãn.
export const dynamic = "force-dynamic";

export const POST = apiV1Route<{ id: string }>(async ({ session, request, params }) =>
  apiResult(201, await proposalDraftFileToQuoteFor(session, params.id, await readJsonBody(request))),
);
