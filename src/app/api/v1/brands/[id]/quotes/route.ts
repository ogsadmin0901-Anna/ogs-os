import { apiResult, apiV1Route, readJsonBody } from "@/lib/tasks/api-v1";
import { createQuoteFor, listBrandQuotesFor } from "@/lib/quotes/quote-server";

// /api/v1/brands/<id>/quotes (OGS-176) — báo giá có phiên bản của 1 Nhãn của khách.
//   GET: danh sách (mới nhất trước) — CEO, Quản lý / Nhân viên của nhóm khách, Finance (chỉ đọc).
//   POST { file_url }: báo giá đầu tiên v1 ở Nháp (201) — CEO, Quản lý, Nhân viên. Nhãn đã có báo giá → 409 (dùng new-version).
// Luật: src/lib/quotes/quote-model.ts · ghi: quote-store.ts.
export const dynamic = "force-dynamic";

export const GET = apiV1Route<{ id: string }>(async ({ session, params }) => listBrandQuotesFor(session, params.id));

export const POST = apiV1Route<{ id: string }>(async ({ session, request, params }) =>
  apiResult(201, await createQuoteFor(session, params.id, await readJsonBody(request))),
);
