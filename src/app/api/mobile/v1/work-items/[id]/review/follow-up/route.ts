import { mobileRoute, readJson } from "@/lib/mobile/api";
import { requestMobileFollowUp } from "@/lib/mobile/review";

// POST /api/mobile/v1/work-items/<id>/review/follow-up { note } — Yêu cầu sửa tiếp khi code đã gộp (requestFollowUp: Xong → Đang làm).
export const dynamic = "force-dynamic";

export const POST = mobileRoute<{ id: string }>(async ({ request, params }) =>
  requestMobileFollowUp(params.id, await readJson(request)),
);
