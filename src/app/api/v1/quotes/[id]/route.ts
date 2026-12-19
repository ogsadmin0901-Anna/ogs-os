import { apiV1Route, readJsonBody } from "@/lib/tasks/api-v1";
import { updateQuoteFileFor } from "@/lib/quotes/quote-server";

// PATCH /api/v1/quotes/<id> { file_url } (OGS-176) — đổi file báo giá. Chỉ trước khi CEO duyệt; từ CEO đã duyệt trở đi chỉ đọc → 409.
export const dynamic = "force-dynamic";

export const PATCH = apiV1Route<{ id: string }>(async ({ session, request, params }) =>
  updateQuoteFileFor(session, params.id, await readJsonBody(request)),
);
