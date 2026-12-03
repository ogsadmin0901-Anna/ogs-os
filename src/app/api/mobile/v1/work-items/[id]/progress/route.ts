import { mobileRoute, readJson } from "@/lib/mobile/api";
import { setMobileWorkItemProgress } from "@/lib/mobile/work-items";

// POST /api/mobile/v1/work-items/<id>/progress { percent } — chỉ việc không có checklist (mode "manual").
export const dynamic = "force-dynamic";

export const POST = mobileRoute<{ id: string }>(async ({ session, request, params }) =>
  setMobileWorkItemProgress(session, params.id, await readJson(request)),
);
