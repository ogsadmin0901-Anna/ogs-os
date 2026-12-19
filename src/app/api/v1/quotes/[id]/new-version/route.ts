import { apiResult, apiV1Route, readJsonBody } from "@/lib/tasks/api-v1";
import { newVersionFor } from "@/lib/quotes/quote-server";

// POST /api/v1/quotes/<id>/new-version { file_url? } (OGS-176) — phiên bản mới (version + 1, Nháp) từ bản mới nhất của nhãn; bản cũ →
// Đã thay thế. Bản Khách xác nhận / không phải bản mới nhất → 409. Không gửi file → dùng lại file bản cũ.
export const dynamic = "force-dynamic";

export const POST = apiV1Route<{ id: string }>(async ({ session, request, params }) =>
  apiResult(201, await newVersionFor(session, params.id, await readJsonBody(request))),
);
