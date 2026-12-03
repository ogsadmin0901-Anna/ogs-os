import { mobileRoute, readJson } from "@/lib/mobile/api";
import { requestMobileCodeChanges } from "@/lib/mobile/review";

// POST /api/mobile/v1/work-items/<id>/review/request-changes { note } — Góp ý / Yêu cầu sửa (requestCodeChanges của Web).
export const dynamic = "force-dynamic";

export const POST = mobileRoute<{ id: string }>(async ({ request, params }) =>
  requestMobileCodeChanges(params.id, await readJson(request)),
);
