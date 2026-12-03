import { mobileRoute, readJson } from "@/lib/mobile/api";
import { completeMobileHumanStep } from "@/lib/mobile/review";

// POST /api/mobile/v1/work-items/<id>/human-step/complete { step, note? } — Xong bước người (completeHumanStep của Web).
export const dynamic = "force-dynamic";

export const POST = mobileRoute<{ id: string }>(async ({ request, params }) =>
  completeMobileHumanStep(params.id, await readJson(request)),
);
