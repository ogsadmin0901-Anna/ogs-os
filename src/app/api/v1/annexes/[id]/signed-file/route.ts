import { apiV1Route, readJsonBody } from "@/lib/tasks/api-v1";
import { annexSignedFileFor } from "@/lib/annexes/annex-server";

// POST /api/v1/annexes/<id>/signed-file { signed_file_url } (OGS-177) — file hai bên ký (CEO đã duyệt → Đã ký). Thiếu file / sai trạng thái → 422.
export const dynamic = "force-dynamic";

export const POST = apiV1Route<{ id: string }>(async ({ session, request, params }) =>
  annexSignedFileFor(session, params.id, await readJsonBody(request)),
);
